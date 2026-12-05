## MODIFIED Requirements

### Requirement: Branch schedule configs can be created, read, updated, and deleted
The system SHALL provide CRUD endpoints for `BranchScheduleConfig` under `/branch-schedule-configs`, gated by `@RequirePermissions({ action, subject: 'branch-schedule-configs' })`, following the module structure (`module.ts`/`service.ts`/`controller.ts`/`mapper.ts`/`types.ts`/`dto`) used by `employees`. The config SHALL NOT have an `allowCustomAvailabilityTime` field: partial registration windows are always allowed, and a request carrying that field SHALL be rejected with `400`.

#### Scenario: Create and fetch a config
- **WHEN** a client with `create` permission submits a `branchId` and scheduling fields (`availabilityOpenDaysBefore`, `availabilityCloseHoursBefore`, `scheduleGenerationDay`, `maxKhungPerDay`, `note`)
- **THEN** a `BranchScheduleConfig` is created and `GET /branch-schedule-configs/:id` returns it via the module's mapper, without `allowCustomAvailabilityTime`

#### Scenario: Removed field is rejected
- **WHEN** a client sends `allowCustomAvailabilityTime` in a create or update body
- **THEN** the system responds `400`

#### Scenario: Lookup by branch id
- **WHEN** a client calls `GET /branch-schedule-configs/branch/:branchId`
- **THEN** the config for that branch is returned (or a 404 if the branch has no config yet)

#### Scenario: Unauthorized request is rejected
- **WHEN** a client without the matching `branch-schedule-configs` permission calls any endpoint
- **THEN** the request is rejected per the global `PermissionsGuard` (403)
