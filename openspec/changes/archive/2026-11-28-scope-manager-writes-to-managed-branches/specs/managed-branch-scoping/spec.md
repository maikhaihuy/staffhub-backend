# Spec Delta

## ADDED Requirements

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
