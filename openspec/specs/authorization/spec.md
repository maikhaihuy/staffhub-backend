# Authorization Specification

## Purpose

Define how the StaffHub backend authorizes authenticated requests. Authorization
is a permission-based RBAC model enforced **globally, deny-by-default**:
every request is authenticated by `JwtAccessGuard` and then authorized by
`PermissionsGuard`, which builds a CASL `Ability` from the caller's role
grants and checks it against the route's declared `(action, subject)`
requirements.

The permission data model is `Permission(action, subject)` → `RolePermission`
→ `Role` → `UserRole` → `User` (many-to-many; a `User` always holds one or
more `Role`s).

## Requirements

### Requirement: Global authentication guard

The system SHALL authenticate every request with `JwtAccessGuard` (passport
`jwt` strategy) registered globally, before any authorization check runs.

#### Scenario: Missing or invalid token on a protected route

- **GIVEN** a route that is not marked `@Public()`
- **WHEN** a request arrives with no bearer token or an invalid/expired one
- **THEN** the system responds `401 Unauthorized` and never reaches
  `PermissionsGuard`.

#### Scenario: Valid token

- **GIVEN** a route that is not marked `@Public()`
- **WHEN** a request arrives with a valid access token
- **THEN** the authenticated user is attached to the request and evaluation
  proceeds to `PermissionsGuard`.

### Requirement: Per-request permission loading

The system SHALL load the caller's permissions fresh from the database on each
request inside the JWT access strategy, rather than trusting permissions baked
into the token, so that role/permission changes take effect immediately. The
strategy SHALL load every role the user holds (`roles.rolePermissions.permission`,
including each `RolePermission`'s own `condition`), and expose `permissions`
as the union of `{ action, subject, condition }` entries across all of the
user's roles, for `PermissionsGuard` to build a CASL `Ability` from.

#### Scenario: Permissions resolved from all of the user's roles

- **WHEN** the access token is validated
- **THEN** the strategy loads the user with every held role's
  `rolePermissions.permission` and exposes `permissions` as the union of
  `{ action, subject, condition }` entries across all of them on the
  authenticated user.

#### Scenario: A grant's condition travels with it, not with the shared permission

- **GIVEN** two roles both hold `RolePermission` rows for the same
  `Permission` (`read`/`time-logs`), one with a `condition` set on its
  `RolePermission` row and one without
- **WHEN** each role's user logs in
- **THEN** each user's `permissions` entry for `read`/`time-logs` reflects
  only *that role's* `RolePermission.condition` — never the other role's.

#### Scenario: A user holding both roles gets both grants

- **GIVEN** the same two roles as above, and a single user who holds both of
  them
- **WHEN** that user logs in
- **THEN** their `permissions` list includes two separate `read`/`time-logs`
  entries — one conditioned, one not — so their built `Ability` grants the
  unconditioned access (the broader of the two).

### Requirement: CASL ability construction

The system SHALL build a `@casl/ability` `Ability` (via `@casl/prisma`'s
`createPrismaAbility`) for each authenticated request from the caller's
`permissions` list (the union across all of the caller's roles — see
"Per-request permission loading"), adding one CASL rule per granted
`(action, subject)` entry. When a granted entry carries a `condition`, the
system SHALL resolve `"$self"` tokens in it against the caller's identity
(`employeeId` under an `employeeId` key, `userId` under a `userId` key) and
`"$managedBranches"` tokens against the caller's list of managed branch ids
(see the `managed-branch-scoping` capability), before adding it as that
rule's conditions. `PermissionsGuard` SHALL attach the built `Ability` to the
request for handlers/services to use for row-level enforcement.

#### Scenario: An unconditioned grant becomes an unconditioned CASL rule

- **GIVEN** a `Manager`'s unconditioned `read:time-logs` grant
- **WHEN** their `Ability` is built
- **THEN** it includes a rule granting `read` on `time-logs` with no
  conditions, so `accessibleBy(ability, 'read')['time-logs']` matches every
  row.

#### Scenario: A conditioned grant becomes a conditioned CASL rule

- **GIVEN** an `Employee`'s `read:time-logs` grant with
  `condition: { "employeeId": "$self" }` and the caller's `employeeId` is 42
- **WHEN** their `Ability` is built
- **THEN** it includes a rule granting `read` on `time-logs` with resolved
  conditions `{ employeeId: 42 }`.

#### Scenario: A managed-branches-conditioned grant becomes a resolved CASL rule

- **GIVEN** a `Manager`'s `read:master-shifts` grant with
  `condition: { "branchId": { "in": "$managedBranches" } }` and the caller's
  managed branch ids are `[1, 2]`
- **WHEN** their `Ability` is built
- **THEN** it includes a rule granting `read` on `master-shifts` with
  resolved conditions `{ branchId: { in: [1, 2] } }`.

#### Scenario: Two roles each contribute their own rules

- **GIVEN** a user holding both `Manager` (unconditioned `read:time-logs`)
  and `Employee` (`read:time-logs` conditioned on `$self`)
- **WHEN** their `Ability` is built
- **THEN** it includes both the unconditioned rule and the conditioned rule,
  so `accessibleBy` matches every row (CASL's own semantics: any one
  matching rule is enough — the unconditioned rule subsumes the conditioned
  one here).

### Requirement: Global authorization guard is deny-by-default

The system SHALL authorize every non-public request with `PermissionsGuard`
registered globally after `JwtAccessGuard`. A protected route that declares
none of `@Public()`, `@SkipPermissions()`, or `@RequirePermissions()` SHALL be
denied.

#### Scenario: Protected route with no authorization annotation

- **GIVEN** an authenticated request to a route with no authorization decorator
- **WHEN** `PermissionsGuard` evaluates the route
- **THEN** the system responds `403 Forbidden` (deny-by-default).

#### Scenario: Authenticated user is absent

- **GIVEN** a route reaches `PermissionsGuard`
- **WHEN** no authenticated user is present on the request
- **THEN** the system responds `403 Forbidden`.

### Requirement: Public routes bypass authentication and authorization

The system SHALL allow routes annotated with `@Public()` to be reached without a
token and without any permission check. Both `JwtAccessGuard` and
`PermissionsGuard` SHALL honor this annotation.

#### Scenario: Login endpoint is reachable without a token

- **GIVEN** `POST /api/auth/login/zalo` (or `login`, `refresh`, `dev/login`)
  annotated `@Public()`
- **WHEN** a request arrives with no bearer token
- **THEN** the route handler executes (any resulting failure comes from the
  handler's own logic, not from the guards).

### Requirement: Skip-permissions routes require authentication only

The system SHALL allow routes annotated with `@SkipPermissions()` to run for any
authenticated user without a specific `(action, subject)` permission. These are
authenticated self-service routes (e.g. logout, active sessions).

#### Scenario: Self-service route for a non-privileged user

- **GIVEN** `GET /api/auth/active-sessions` annotated `@SkipPermissions()`
- **WHEN** an authenticated user with no elevated permissions calls it
- **THEN** the system responds `200 OK`.

### Requirement: Required-permission matching

The system SHALL allow a request only when, for **every**
`@RequirePermissions({ action, subject })` rule declared on the route, a CASL
`Ability` built from the caller's granted permissions (see "CASL ability
construction") returns `true` for `ability.can(action, subject)` evaluated as
a **subject-type check** (the subject passed as its type string, not a
fetched instance) — so a rule is satisfied by any matching grant regardless
of whether that grant carries a condition, mirroring CASL's own semantics for
checking access to a subject type before any row is fetched. A missing match
SHALL result in `403 Forbidden`.

#### Scenario: Caller holds the required permission

- **GIVEN** a route requiring `{ action: 'read', subject: 'branches' }`
- **WHEN** a user whose role grants `read`/`branches` calls it
- **THEN** the system responds with the handler's success result.

#### Scenario: Caller lacks the required permission

- **GIVEN** a route requiring `{ action: 'create', subject: 'branches' }`
- **WHEN** a user whose role grants only `read`/`branches` calls it
- **THEN** the system responds `403 Forbidden`.

#### Scenario: Multiple required rules use AND semantics

- **GIVEN** a route declaring more than one required permission
- **WHEN** the caller matches some but not all of the rules
- **THEN** the system responds `403 Forbidden`.

#### Scenario: A conditioned grant still passes the route-level check

- **GIVEN** a route requiring `{ action: 'read', subject: 'time-logs' }`
- **WHEN** a user whose only grant for `time-logs` carries
  `condition: { "employeeId": "$self" }` calls it
- **THEN** the request is authorized at the route level (the condition
  narrows *which rows* are visible, evaluated separately — see "Row-scoped
  subjects apply CASL `accessibleBy` filters").

### Requirement: Wildcard permissions

The system SHALL treat `action === 'manage'` as matching any action and
`subject === 'all'` as matching any subject, so that an administrator granted
`manage`/`all` satisfies every requirement.

#### Scenario: Administrator with manage/all

- **GIVEN** a user whose role grants `manage`/`all`
- **WHEN** the user calls any route requiring a specific `(action, subject)`
- **THEN** the requirement is satisfied and the request is authorized.

### Requirement: Dedicated actions for privileged sub-operations

The system SHALL model privileged or self-service sub-operations as their own
`(action, subject)` permissions rather than folding them into the generic
`update`, so a role can hold a self-service action without gaining full edit
rights over the subject. These actions are: `check-in`/`check-out` on
`assignments`, `approve`/`cancel` on `leave-requests`, `verify` on `time-logs`,
`generate` on `master-shifts`, and `complete` on `tasks`. The routes for those
operations SHALL require the dedicated action.

#### Scenario: Employee checks in without full assignment edit rights

- **GIVEN** an `Employee` granted `check-in`/`check-out` on `assignments` but not
  `update:assignments`
- **WHEN** the employee calls `POST /api/assignments/:id/check-in`
- **THEN** the request is authorized, while `PATCH /api/assignments/:id` (which
  requires `update:assignments`) is denied `403 Forbidden`.

#### Scenario: Privileged actions are withheld from employees

- **GIVEN** the seeded `Employee` role
- **WHEN** the employee calls `PUT /api/leave-requests/:id/approve`
  (`approve:leave-requests`), `PUT /api/time-tracking/:id/verify`
  (`verify:time-logs`), or `POST /api/master-shifts/generate`
  (`generate:master-shifts`)
- **THEN** each request is denied `403 Forbidden`, since only `Manager`/`Admin`
  hold those actions.

#### Scenario: Setting pay is gated by the pay-rate subject

- **GIVEN** `POST /api/employees/:id/hourly-rates` requires
  `update:employee-hourly-rates`
- **WHEN** a `Manager` (who holds only `read` on `employee-hourly-rates`) calls it
- **THEN** the request is denied `403 Forbidden`; only `Admin` may set pay rates.

### Requirement: Row-scoped subjects apply CASL `accessibleBy` filters

The system SHALL apply `accessibleBy(ability, action)[subject]` as an
additional Prisma `where` filter on list/detail queries for `time-logs`,
`leave-requests`, `assignments`, `payroll-entries`, `availability`,
`attendance-history`, `master-shifts`, `employees`,
`branch-schedule-configs`, `master-shift-templates`, `sub-shift-templates`,
and `task-templates`, so a caller only sees rows their `Ability`'s rules
(including any resolved `$self` or `$managedBranches` conditions) actually
grant.

#### Scenario: Self-scoped list is filtered to the caller's own rows

- **GIVEN** an `Employee` whose only `read` grant on `time-logs` carries
  `condition: { "employeeId": "$self" }`
- **WHEN** the employee calls `GET /api/time-tracking`
- **THEN** the response contains only time logs whose `employeeId` matches
  the caller, never another employee's time logs.

#### Scenario: Self-scoped detail read on another employee's row 404s

- **GIVEN** an `Employee` scoped as above
- **WHEN** the employee calls `GET /api/time-tracking/:id` for a time log
  belonging to a different employee
- **THEN** the system responds `404 Not Found` (not `403 Forbidden`), so the
  response does not confirm whether the row exists.

#### Scenario: Unscoped caller is unaffected

- **GIVEN** a `Manager` holding an unconditioned `read:time-logs` grant
- **WHEN** the manager calls `GET /api/time-tracking`
- **THEN** the response contains every employee's time logs, unchanged from
  an unconditioned grant's behavior today.

#### Scenario: Branch-scoped list is filtered to the caller's managed branches

- **GIVEN** a `Manager` whose only `read` grant on `master-shifts` carries
  `condition: { "branchId": { "in": "$managedBranches" } }` and whose
  managed branches are Branch A and Branch B
- **WHEN** the manager calls `GET /api/master-shifts`
- **THEN** the response contains only master shifts at Branch A or Branch B.

#### Scenario: The seeded Manager role's branch-scheduling reads are filtered

- **GIVEN** the seeded `Manager` role's `read` grants on
  `branch-schedule-configs`, `master-shift-templates`,
  `sub-shift-templates`, and `task-templates` (each conditioned on
  `{ "branchId": { "in": "$managedBranches" } }`), and a caller holding only
  that role with `ManagerBranch` rows for Branch A but not Branch B
- **WHEN** the caller lists any of those four subjects
- **THEN** the response includes only rows for Branch A.

#### Scenario: A relation-based managed-branches condition is applied for employees

- **GIVEN** the seeded `Manager` role's `read` grant on `employees`,
  conditioned on
  `{ "employeeBranches": { "some": { "branchId": { "in": "$managedBranches" } } } }`,
  and a caller holding only that role with a `ManagerBranch` row for
  Branch A
- **WHEN** the caller calls `GET /api/employees`
- **THEN** the response includes only employees with at least one
  `EmployeeBranch` row in Branch A.

### Requirement: Unresolvable `$self` token denies the request

The system SHALL, when a matched grant's `condition` requires substituting
`$self` for an identifier the caller does not have (e.g. a condition keyed
on `employeeId` for a caller with no linked `Employee`), or when a
`condition` contains a token the system does not recognize at all, log a
warning and exclude that one rule from the built `Ability` — never throw,
and never build an `Ability` rule with an unsatisfiable or silently-empty
condition. The request as a whole is denied only if, after dropping any
unresolvable rules, no surviving rule satisfies the route's required
`(action, subject)` — the same outcome as if the caller simply held one
fewer grant, not a guaranteed deny triggered directly by the bad condition.

#### Scenario: User with no employee record hits an employee-scoped route, with no other grant

- **GIVEN** a caller whose `AuthenticatedUserDto.employeeId` is undefined
- **WHEN** the caller's only matching grant for the route carries
  `condition: { "employeeId": "$self" }`
- **THEN** that rule is dropped (with a logged warning) and the caller has
  no surviving rule for the route, so the system responds `403 Forbidden` —
  the same end result as before, but reached because no rule remains, not
  because resolution itself throws.

#### Scenario: A caller with one unresolvable grant and one valid grant is still authorized

- **GIVEN** a caller whose `AuthenticatedUserDto.employeeId` is undefined,
  holding two grants for the same route's required `(action, subject)`: one
  with `condition: { "employeeId": "$self" }` (unresolvable) and one with no
  condition
- **WHEN** the caller calls the route
- **THEN** the unresolvable grant is dropped (with a logged warning) and the
  request is authorized via the unconditioned grant — the route is not
  denied just because one of the caller's several grants happened to be
  unresolvable.

#### Scenario: An unrecognized condition token is dropped the same way

- **GIVEN** a grant whose `condition` contains a token the system does not
  recognize (not `$self` and not any other supported token)
- **WHEN** a caller holding that grant calls a route requiring it
- **THEN** the rule is dropped (with a logged warning), evaluated the same
  as an unresolvable `$self` token — the system never fails open by
  treating an unrecognized token as an unconditioned (unscoped) grant.

### Requirement: `$managedBranches` token resolution never fails on an empty list

Unlike `$self` (which throws when the caller lacks the identifier a
condition requires — see "Unresolvable `$self` token denies the request"),
resolving `"$managedBranches"` against a caller with zero `ManagerBranch`
rows SHALL succeed and resolve to an empty array, not throw. An empty array
is a legitimate, filtering-out-everything condition value, not a missing
identifier.

#### Scenario: Caller with no managed branches still gets a resolved (empty) rule

- **GIVEN** a caller whose role grants a permission with
  `condition: { "branchId": { "in": "$managedBranches" } }`, and the caller
  has zero `ManagerBranch` rows
- **WHEN** their `Ability` is built
- **THEN** the rule is included with resolved conditions
  `{ branchId: { in: [] } }` — it is not dropped, and building the `Ability`
  does not log a warning or throw.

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
