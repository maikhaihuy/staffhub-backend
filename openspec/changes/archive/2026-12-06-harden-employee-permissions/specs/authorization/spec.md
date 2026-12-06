## MODIFIED Requirements

### Requirement: Permission data model and role seeding

The system SHALL model permissions as unique `(action, subject)` rows joined
to roles via `RolePermission`, with each `User` assigned one or more `Role`s
via `UserRole`. `RolePermission` SHALL carry an optional `condition` (a
partial Prisma `where` object, bearing `$self` and/or `$managedBranches`
tokens) scoping that specific role's grant of the permission — independent
of whether any other role's grant of the same `Permission` is conditioned,
and independent of what other roles a given user also happens to hold. The
seed SHALL provision permissions covering every annotated subject and the
base roles, attaching a `condition` directly to the relevant
`RolePermission` entries rather than seeding parallel dedicated permission
rows to fork conditioned and unconditioned grants of the same action apart.

#### Scenario: Unique action/subject constraint

- **WHEN** permissions are seeded
- **THEN** `(action, subject)` is unique (enforced by a database unique
  index), so re-seeding is idempotent.

#### Scenario: Base role permission sets follow least privilege

- **WHEN** roles are seeded
- **THEN** `Admin` receives every permission; `Manager` receives full CRUD on
  the scheduling and operational subjects, the privileged actions
  (`approve`/`verify`/`generate`, plus `check-in`/`check-out`/`cancel`/`complete`),
  `read` on branches/pay-rates and `create`/`read`/`update` on employees, but
  **no** access to the RBAC/admin subjects (`users`, `roles`, `permissions`,
  `role-permissions`, `user-roles`, `manager-branches`) and no `update` on
  pay-rates; and `Employee` receives `read` on the schedule plus self-service
  writes (`create` on leave-requests, full CRUD on availability, and the
  dedicated `check-in`/`check-out`/`cancel`/`complete` actions), but not
  pay-rates, not the RBAC/admin subjects, not the privileged
  `approve`/`verify`/`generate` actions, not the coarse `update` on
  assignments/leave-requests/time-logs, and **no `create` on `time-logs` or
  `attendance-history`** (staff do not record their own hours; the Manager
  corrects actual hours). `Employee`'s `read` grants on `time-logs`,
  `leave-requests`, `assignments`, `availability`, `attendance-history`,
  `payroll-entries` and `employees`, and its `create` grants on
  `leave-requests` and `availability`, carry a `RolePermission.condition`
  scoping them to `$self` (for `employees`: `{ "userId": "$self" }`, the
  caller's own employee record); `Manager`'s and `Admin`'s grants of the same
  actions on those subjects carry no `$self` condition. `check-in`/`check-out`
  on `assignments` carry a `$self` condition on *every* role's grant, since
  checking in/out is inherently self-only regardless of role. Every seeded
  user (including the dev-login employee) holds exactly one `UserRole` row
  post-migration.

#### Scenario: Employee reads only their own employee record

- **GIVEN** a caller holding only the seeded `Employee` role, linked to
  employee E1, and another employee E2 in the same branch
- **WHEN** the caller calls `GET /api/employees`
- **THEN** the response contains only E1
- **AND WHEN** the caller calls `GET /api/employees/{E2.id}`
- **THEN** the system responds `404 Not Found`, while
  `GET /api/employees/{E1.id}` returns E1.

#### Scenario: Employee cannot create time logs or attendance history

- **GIVEN** a caller holding only the seeded `Employee` role
- **WHEN** the caller calls `POST /api/time-tracking` or
  `POST /api/attendance-history`, even for their own assignment
- **THEN** the system responds `403 Forbidden`.

#### Scenario: RBAC/admin subjects are not editable by non-admins

- **GIVEN** the seeded role sets
- **WHEN** a `Manager` attempts to change a user's roles via
  `POST /api/users/:id/roles`
- **THEN** the request is denied `403 Forbidden`, because only `Admin` holds
  permissions on the `users`, `roles`, `permissions`, `role-permissions`,
  `user-roles`, and `manager-branches` subjects (closing the self-promotion
  escalation path).

## ADDED Requirements

### Requirement: Self-service writes cannot set privileged fields

The system SHALL require the matching privileged permission, checked against
the concrete row (so a conditional — self- or branch-scoped — privileged
grant covers only the rows it matches), before a write may set a field that
only a supervisor may set — independent of which role granted the base write
action, so a custom role given `create`/`update`/`complete` through the API
cannot bypass it:

- `POST /api/time-tracking` with `status` other than `PENDING`, or a
  `multiplier` other than `1`, requires `verify:time-logs`; otherwise
  `403 Forbidden`. The time log's `employeeId` MUST equal the referenced
  assignment's employee; otherwise `400 Bad Request`.
- `PUT /api/time-tracking/:id` changing `status` or `multiplier` requires
  `verify:time-logs` on that time log; otherwise `403 Forbidden`.
- `POST /api/leave-requests` with `status` other than `PENDING` requires
  `approve:leave-requests`; otherwise `403 Forbidden`. Omitting `status`
  files the request as `PENDING`. The leave request's `absenceEmployeeId`
  MUST equal the referenced assignment's employee; otherwise
  `400 Bad Request`. `PUT /api/leave-requests/:id` setting a
  `status` other than `PENDING` likewise requires `approve:leave-requests`
  on that leave request.
- `POST /api/attendance-history` with `action: MANAGER_ADJUST` requires
  `update:assignments` on the referenced assignment; otherwise
  `403 Forbidden`.
- `POST /api/tasks/:id/complete` with a `completedByEmployeeId` other than
  the caller's own employee requires `update:tasks` on that task; otherwise
  `403 Forbidden`. Omitting `completedByEmployeeId` records the caller.

#### Scenario: Non-verifier cannot create a verified time log

- **GIVEN** a caller holding `create:time-logs` but not `verify:time-logs`
- **WHEN** the caller posts a time log with `status: VERIFIED` (or
  `multiplier: 1.5`)
- **THEN** the system responds `403 Forbidden` and no time log is created.

#### Scenario: Verifier may create a verified time log

- **GIVEN** a `Manager` holding `create` and `verify` on `time-logs`
- **WHEN** the manager posts a time log with `status: VERIFIED` and
  `multiplier: 1.5` for an employee's own assignment
- **THEN** the time log is created with that status and multiplier.

#### Scenario: A branch-scoped verifier cannot verify another branch's time log

- **GIVEN** a caller whose `verify:time-logs` grant is conditioned on the
  time log's assignment being in their managed branches, and an assignment
  in a branch they do not manage
- **WHEN** the caller posts a time log with `status: VERIFIED` for that
  assignment
- **THEN** the system responds `403 Forbidden`.

#### Scenario: Update cannot verify a time log or decide a leave without the privilege

- **GIVEN** a caller holding `update` on `time-logs` and `leave-requests`
  but neither `verify` nor `approve`
- **WHEN** the caller updates a time log's `status` to `VERIFIED` (or its
  `multiplier` to `1.5`), or a pending leave request's `status` to
  `APPROVED`
- **THEN** the system responds `403 Forbidden` and nothing changes, while
  editing other fields (e.g. `note`, `reason`) still succeeds.

#### Scenario: Time log employee must match the assignment

- **GIVEN** assignment A belonging to employee E1
- **WHEN** any caller posts a time log for assignment A with
  `employeeId` = E2
- **THEN** the system responds `400 Bad Request`.

#### Scenario: Staff cannot file an already-decided leave request

- **GIVEN** a caller holding the seeded `Employee` role (`create` on
  `leave-requests`, no `approve`)
- **WHEN** the caller posts a leave request for their own assignment with
  `status: APPROVED`
- **THEN** the system responds `403 Forbidden` and no leave request is
  created
- **AND WHEN** the caller omits `status`
- **THEN** the leave request is created with `status: PENDING`.

#### Scenario: Leave can only be requested for one's own shift

- **GIVEN** assignment A belonging to employee E2
- **WHEN** any caller posts a leave request for A with
  `absenceEmployeeId` = E1 (including a self-scoped E1 whose own id is used)
- **THEN** the system responds `400 Bad Request`.

#### Scenario: Approver may file a decided leave request

- **GIVEN** a `Manager` holding `create` and `approve` on `leave-requests`
- **WHEN** the manager posts a leave request with `status: APPROVED`
- **THEN** the leave request is created with that status.

#### Scenario: Manager adjustment requires edit rights on the assignment

- **GIVEN** a caller holding `create:attendance-history` but not
  `update:assignments` on assignment A
- **WHEN** the caller posts attendance history for A with
  `action: MANAGER_ADJUST`
- **THEN** the system responds `403 Forbidden`; the same caller may still
  post `CHECK_IN`, `CHECK_OUT` or `REPLACEMENT_REQUEST` within their
  `create` scope.

#### Scenario: Employee cannot complete a task as a colleague

- **GIVEN** a caller holding the seeded `Employee` role (no `update:tasks`),
  linked to employee E1, and employee E2 assigned to the task's shift
- **WHEN** the caller calls `POST /api/tasks/:id/complete` with
  `completedByEmployeeId` = E2
- **THEN** the system responds `403 Forbidden` and no completion is recorded
- **AND WHEN** the caller omits `completedByEmployeeId` (or sends E1) and E1
  is assigned to the task's shift
- **THEN** the completion is recorded as E1.

#### Scenario: Manager completes a task on an employee's behalf

- **GIVEN** a `Manager` managing the task's branch, and employee E2 assigned
  to the task's shift
- **WHEN** the manager calls `POST /api/tasks/:id/complete` with
  `completedByEmployeeId` = E2
- **THEN** the completion is recorded as E2.

#### Scenario: Manager of another branch cannot act on the task or assignment

- **GIVEN** a `Manager` who does not manage the branch of task T or of
  assignment A
- **WHEN** the manager completes T with another employee's
  `completedByEmployeeId`, or posts `MANAGER_ADJUST` for A
- **THEN** the system responds `403 Forbidden`.
