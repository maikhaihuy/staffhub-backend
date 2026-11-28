# Spec Delta

## ADDED Requirements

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
