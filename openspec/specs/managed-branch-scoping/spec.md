# Managed Branch Scoping Specification

## Purpose

Let a role-permission grant scope its rows to only the branches a manager
has been assigned to manage, distinct from the branches an employee
personally works at, via a `ManagerBranch` model and a `$managedBranches`
condition token.

## Requirements

### Requirement: `ManagerBranch` records manager-to-branch assignments

The system SHALL model which branches a user manages as a `ManagerBranch`
table (`userId`, `branchId`), independent of `EmployeeBranch` (which records
where an employee works, not what they manage). A user MAY manage zero,
one, or many branches.

#### Scenario: A user manages no branches by default

- **WHEN** a user is created
- **THEN** they have no `ManagerBranch` rows until explicitly assigned.

#### Scenario: A manager manages branches they don't personally work at

- **GIVEN** a regional manager with no `EmployeeBranch` rows for Branch A
- **WHEN** they are assigned Branch A via `ManagerBranch`
- **THEN** Branch A appears in their managed branches, independent of
  whether it appears in their own work branches.

### Requirement: Managed-branch assignment endpoints

The system SHALL expose endpoints to assign and remove a user's managed
branches (`POST`/`DELETE` on a `manager-branches` resource), gated by
`RequirePermissions({ action: 'update', subject: 'manager-branches' })`.

#### Scenario: Admin assigns a managed branch

- **GIVEN** an `Admin` holding `update:manager-branches`
- **WHEN** they assign Branch A to a manager
- **THEN** the manager's managed branches include Branch A.

#### Scenario: Non-admin cannot assign managed branches

- **GIVEN** a caller whose role does not grant `update:manager-branches`
- **WHEN** they attempt to assign a managed branch
- **THEN** the system responds `403 Forbidden`.

### Requirement: `$managedBranches` condition token

A `RolePermission.condition` MAY reference `"$managedBranches"` the same way
it references `"$self"`. The system SHALL resolve it, per the `authorization`
capability's condition-resolution mechanism, to the caller's list of managed
branch ids (from `ManagerBranch`), for use against a `branchId`-bearing field
(typically with Prisma's `in` operator, e.g.
`{ "branchId": { "in": "$managedBranches" } }`). An empty managed-branches
list is a valid resolution (the caller manages no branches) — the condition
resolves to an empty array, filtering out all rows, rather than being
treated as an error.

#### Scenario: A manager sees only rows for branches they manage

- **GIVEN** a `Manager` role holding `read:master-shifts` with
  `condition: { "branchId": { "in": "$managedBranches" } }`, and a caller
  whose `ManagerBranch` rows are Branch A and Branch B
- **WHEN** the caller lists master shifts
- **THEN** the response includes only master shifts whose `branchId` is A
  or B.

#### Scenario: A manager with no managed branches sees nothing, not an error

- **GIVEN** the same grant as above, but the caller has zero `ManagerBranch`
  rows
- **WHEN** the caller lists master shifts
- **THEN** the request succeeds with an empty result — the rule is not
  dropped and the request is not denied, unlike an unresolvable `$self`.

### Requirement: Seeded Manager role scopes branch-scheduling subjects to managed branches

The system SHALL apply the `$managedBranches` condition
(`{ "branchId": { "in": "$managedBranches" } }`) to the seeded `Manager`
role's grant of every branch-scheduling subject that carries a direct
`branchId` field: `branch-schedule-configs`, `master-shift-templates`,
`sub-shift-templates`, `task-templates`, and `master-shifts`. A `Manager`
SHALL only read, create, update, or delete rows on these subjects for
branches present in their own `ManagerBranch` assignments.

#### Scenario: A seeded Manager only lists master shifts for branches they manage

- **GIVEN** a user holding only the seeded `Manager` role, with `ManagerBranch`
  rows for Branch A but not Branch B
- **WHEN** they list master shifts
- **THEN** the response includes master shifts for Branch A and excludes any
  for Branch B.

#### Scenario: A seeded Manager with no managed branches sees no scheduling rows

- **GIVEN** a user holding only the seeded `Manager` role, with zero
  `ManagerBranch` rows
- **WHEN** they list master shifts, master-shift templates, sub-shift
  templates, task templates, or branch schedule configs
- **THEN** each request succeeds with an empty result, not a `403` or an
  unfiltered list.

### Requirement: Seeded Manager role scopes employees to managed branches

The system SHALL apply a relation-based `$managedBranches` condition
(`{ "employeeBranches": { "some": { "branchId": { "in": "$managedBranches" } } } }`)
to the seeded `Manager` role's grant of the `employees` subject, since
`Employee` has no direct `branchId` field and is instead linked to branches
via `EmployeeBranch`. A `Manager` SHALL only read or update employee records
that have at least one `EmployeeBranch` row in a branch the manager is
assigned to via `ManagerBranch`.

#### Scenario: A seeded Manager only lists employees assigned to a managed branch

- **GIVEN** a user holding only the seeded `Manager` role, with a
  `ManagerBranch` row for Branch A, and an employee whose only
  `EmployeeBranch` row is Branch A
- **WHEN** the manager lists employees
- **THEN** the response includes that employee.

#### Scenario: A seeded Manager does not see employees outside their managed branches

- **GIVEN** the same manager as above, and a second employee whose only
  `EmployeeBranch` row is Branch B (not managed by this manager)
- **WHEN** the manager lists employees
- **THEN** the response excludes the second employee.

### Requirement: Seeded Manager role scopes sub-shifts to managed branches

The system SHALL apply a relation-based `$managedBranches` condition
(`{ "masterShift": { "is": { "branchId": { "in": "$managedBranches" } } } }`)
to the seeded `Manager` role's grant of the `sub-shifts` subject, since
`SubShift` has no direct `branchId` field and is instead linked to a branch
transitively through its parent `MasterShift`. A `Manager` SHALL only read
sub-shifts whose master shift belongs to a branch the manager is assigned to
via `ManagerBranch`.

#### Scenario: A seeded Manager only lists sub-shifts for branches they manage

- **GIVEN** a user holding only the seeded `Manager` role, with a
  `ManagerBranch` row for Branch A but not Branch B, and sub-shifts under
  master shifts belonging to Branch A and Branch B respectively
- **WHEN** the manager lists sub-shifts
- **THEN** the response includes the Branch A sub-shift and excludes the
  Branch B sub-shift.

#### Scenario: A seeded Manager with no managed branches sees no sub-shifts

- **GIVEN** a user holding only the seeded `Manager` role, with zero
  `ManagerBranch` rows
- **WHEN** they list sub-shifts or fetch one by id
- **THEN** the request succeeds with an empty result (or, for fetch-by-id, a
  `404`), not a `403` or an unfiltered result.

### Requirement: Seeded Manager role scopes tasks to managed branches

The system SHALL apply a relation-based `$managedBranches` condition to the
seeded `Manager` role's grant of the `tasks` subject that covers both ways a
`Task` reaches a branch — directly via `masterShift.branchId` for shared
tasks, or transitively via `subShift.masterShift.branchId` for dedicated
tasks — since exactly one of `Task.masterShiftId`/`Task.subShiftId` is set
per task and neither points at a branch directly:

```json
{
  "OR": [
    { "masterShift": { "is": { "branchId": { "in": "$managedBranches" } } } },
    {
      "subShift": {
        "is": {
          "masterShift": {
            "is": { "branchId": { "in": "$managedBranches" } }
          }
        }
      }
    }
  ]
}
```

A `Manager` SHALL only read tasks whose branch (via either path above) is one
they are assigned to manage.

#### Scenario: A seeded Manager sees a shared task on a managed branch's master shift

- **GIVEN** a user holding only the seeded `Manager` role, with a
  `ManagerBranch` row for Branch A, and a `SHARED_MANDATORY` task attached to
  a master shift belonging to Branch A
- **WHEN** the manager lists tasks
- **THEN** the response includes that task.

#### Scenario: A seeded Manager sees a dedicated task on a managed branch's sub-shift

- **GIVEN** the same manager as above, and a `DEDICATED` task attached to a
  sub-shift whose master shift belongs to Branch A
- **WHEN** the manager lists tasks
- **THEN** the response includes that task.

#### Scenario: A seeded Manager does not see tasks outside their managed branches

- **GIVEN** the same manager as above, a shared task on a Branch B master
  shift, and a dedicated task on a Branch B sub-shift (Branch B not managed
  by this manager)
- **WHEN** the manager lists tasks
- **THEN** the response excludes both tasks.

#### Scenario: A seeded Manager with no managed branches sees no tasks

- **GIVEN** a user holding only the seeded `Manager` role, with zero
  `ManagerBranch` rows
- **WHEN** they list tasks or fetch one by id
- **THEN** the request succeeds with an empty result (or, for fetch-by-id, a
  `404`), not a `403` or an unfiltered result.

### Requirement: Seeded Manager role scopes assignments to managed branches

The system SHALL apply a relation-based `$managedBranches` condition
(`{ "subShift": { "is": { "masterShift": { "is": { "branchId": { "in": "$managedBranches" } } } } } }`)
to the seeded `Manager` role's grant of the `assignments` subject, since
`Assignment` has no direct `branchId` field and instead reaches a branch
transitively through its required `subShiftId` → `SubShift.masterShiftId` →
`MasterShift.branchId`. The `Manager` role SHALL keep full CRUD on
`assignments`, but scoped to rows whose branch (via that relation chain) is
one the manager is assigned to via `ManagerBranch`.

#### Scenario: A seeded Manager only lists assignments for branches they manage

- **GIVEN** a user holding only the seeded `Manager` role, with a
  `ManagerBranch` row for Branch A but not Branch B, and `Assignment` rows
  under `SubShift`s belonging to Branch A and Branch B respectively
- **WHEN** the manager lists assignments
- **THEN** the response includes the Branch A assignment and excludes the
  Branch B assignment.

#### Scenario: A seeded Manager with no managed branches sees no assignments

- **GIVEN** a user holding only the seeded `Manager` role, with zero
  `ManagerBranch` rows
- **WHEN** they list assignments or fetch one by id
- **THEN** the request succeeds with an empty result (or, for fetch-by-id, a
  `404`), not a `403` or an unfiltered result.

#### Scenario: A seeded Manager cannot create an assignment on a branch they don't manage

- **GIVEN** a user holding only the seeded `Manager` role, with a
  `ManagerBranch` row for Branch A but not Branch B, and a `SubShift`
  belonging to a Branch B `MasterShift`
- **WHEN** the manager attempts to create an `Assignment` against that
  Branch B `SubShift`
- **THEN** the system denies the write (consistent with how the same
  condition already gates writes on `sub-shifts` and `tasks`).

### Requirement: Seeded Manager role scopes availability (read-only) to managed branches

The system SHALL apply the same relation-based `$managedBranches` condition
used for `assignments`
(`{ "subShift": { "is": { "masterShift": { "is": { "branchId": { "in": "$managedBranches" } } } } } }`)
to the seeded `Manager` role's `read`-only grant of the `availability`
subject, since `Availability` reaches a branch through the identical
`subShiftId` → `SubShift.masterShiftId` → `MasterShift.branchId` chain. The
`Manager` role SHALL hold `read` only on `availability` — no `create`,
`update`, or `delete` — scoped to rows whose branch is one the manager is
assigned to via `ManagerBranch`.

#### Scenario: A seeded Manager only lists availability for branches they manage

- **GIVEN** a user holding only the seeded `Manager` role, with a
  `ManagerBranch` row for Branch A but not Branch B, and `Availability` rows
  under `SubShift`s belonging to Branch A and Branch B respectively
- **WHEN** the manager lists availability
- **THEN** the response includes the Branch A row and excludes the Branch B
  row.

#### Scenario: A seeded Manager with no managed branches sees no availability

- **GIVEN** a user holding only the seeded `Manager` role, with zero
  `ManagerBranch` rows
- **WHEN** they list availability or fetch one by id
- **THEN** the request succeeds with an empty result (or, for fetch-by-id, a
  `404`), not a `403` or an unfiltered result.

### Requirement: Coverage requirements are scoped to managed branches
The seeded Manager role SHALL hold create, read, update and delete on `coverage-requirements`
only for rows whose `branchId` is in the caller's managed branches, and the seeded Employee role
SHALL hold read on `coverage-requirements`. `GET /api/permissions/catalog` SHALL list `branchId`
as the `$managedBranches`-scopable field for `coverage-requirements`.

#### Scenario: Manager sees only their branch
- **GIVEN** coverage requirements exist for branch 1 and branch 2, and Manager A manages only
  branch 1
- **WHEN** Manager A calls `GET /api/coverage-requirements`
- **THEN** only branch 1's requirements are returned

#### Scenario: Manager cannot write another branch's requirement
- **WHEN** Manager A creates a coverage requirement with `branchId` of branch 2, or updates or
  deletes one belonging to branch 2
- **THEN** the system responds `403` for create and `404` for update/delete

### Requirement: Manager branch scope applies to creates
When a caller creates a row of a branch-scoped subject (`master-shift-templates`,
`sub-shift-templates`, `task-templates`, `master-shifts`, `sub-shifts`, `tasks`,
`branch-schedule-configs`, `assignments`), the system SHALL check the
caller's `create` ability against the new row as it would be stored, including the branch it
reaches through its parents, and SHALL respond `403` when it is not allowed. Admin is unaffected.

#### Scenario: Manager creates a template for an unmanaged branch
- **GIVEN** Manager A manages only branch 1
- **WHEN** Manager A creates a master shift template, sub shift template, task template or
  branch schedule config with `branchId` 2
- **THEN** the system responds `403` and nothing is created

#### Scenario: Manager creates under a parent of an unmanaged branch
- **WHEN** Manager A creates a sub shift or task under a master shift of branch 2, or an
  assignment on a sub shift of branch 2
- **THEN** the system responds `403` and nothing is created

### Requirement: Manager branch scope applies to updates and deletes
When a caller updates or deletes a row of a branch-scoped subject (the list above plus
`employees`), the system SHALL treat a row outside the caller's ability for that action as not
found (`404`). An update that would move the row to another branch or parent SHALL also be
allowed for the new branch, otherwise `403`.

#### Scenario: Manager edits another branch's row by id
- **WHEN** Manager A sends `PATCH` or `DELETE` for a master shift template, sub shift, task,
  assignment or schedule config belonging to branch 2
- **THEN** the system responds `404` and the row is unchanged

#### Scenario: Manager moves a row out of their branch
- **WHEN** Manager A updates a branch 1 template with `branchId` 2
- **THEN** the system responds `403` and the row is unchanged

### Requirement: Shift generation respects branch scope
`POST /master-shifts/generate` SHALL check the caller's `generate` ability against the
template's branch and respond `403` when not allowed. The seeded Manager grant of `generate` on
`master-shifts` SHALL carry `{ branchId: { in: "$managedBranches" } }`.

#### Scenario: Generate from another branch's template
- **WHEN** Manager A calls `POST /master-shifts/generate` with a template of branch 2
- **THEN** the system responds `403` and no shift is created

### Requirement: Managers assign employees only to branches they manage
When a Manager creates an employee or changes an employee's `branchIds`, every branch in
`branchIds` SHALL be one the Manager manages; otherwise the system SHALL respond `403`. Updating
an employee who has no managed branch SHALL respond `404`.

#### Scenario: Assign to an extra unmanaged branch
- **WHEN** Manager A creates an employee with `branchIds: [1, 2]`
- **THEN** the system responds `403` and no employee or user is created

#### Scenario: Edit an employee of another branch
- **GIVEN** an employee who works only at branch 2
- **WHEN** Manager A sends `PATCH /employees/:id` for that employee
- **THEN** the system responds `404`

### Requirement: Payroll bonus is scoped to the entry's branch
The seeded Manager grant of `update` on `payroll-entries` SHALL be scoped to entries whose time
log's assignment belongs to a managed branch, and `PATCH /payroll-entries/:id/bonus` SHALL treat
an entry outside that scope as not found (`404`). `GET /permissions/catalog` SHALL document the
scopable field path for `payroll-entries`.

#### Scenario: Bonus on another branch's entry
- **WHEN** Manager A sets a bonus on a payroll entry whose shift was at branch 2
- **THEN** the system responds `404` and the bonus is unchanged

### Requirement: Weekly schedule actions respect branch scope
Opening and reading a week SHALL check the caller's `generate` ability on `master-shifts`, and
publishing SHALL check the caller's `publish` ability on `master-shifts`, against the requested
`branchId`; not allowed → `403` and nothing changes. The seeded Manager grant of `publish` SHALL
carry `{ branchId: { in: "$managedBranches" } }`; Admin holds it unconditioned; Employee lacks it.

#### Scenario: Open another branch's week
- **WHEN** the NVL manager posts `POST /schedules/weeks` for Tân Tạo
- **THEN** the system responds `403` and nothing is created

#### Scenario: Publish another branch's week
- **WHEN** the NVL manager publishes a Tân Tạo week
- **THEN** the system responds `403` and no `publishedAt` changes

#### Scenario: Employee cannot read the planning view
- **WHEN** an Employee calls `GET /schedules/weeks/2026-12-07?branchId=NVL`
- **THEN** the system responds `403`

### Requirement: Closing respects branch scope
Closing or reopening a day or khung SHALL use the caller's `update` ability on `master-shifts` /
`sub-shifts`; a row outside it SHALL be treated as not found (`404`).

#### Scenario: Close another branch's khung
- **WHEN** the NVL manager closes a Tân Tạo sub shift
- **THEN** the system responds `404` and the flag is unchanged
