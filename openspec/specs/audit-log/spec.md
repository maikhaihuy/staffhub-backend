# Audit Log Specification

## Purpose

Record who changed what on the system's mutable, permission-guarded subjects,
and expose that trail through a queryable, admin-gated list endpoint.

## Requirements

### Requirement: Audited mutations are recorded to an append-only audit log
The system SHALL record one `AuditLog` row (`actorId`, `action`, `subject`,
`entityId`, `before`, `after`, `createdAt`) for every successful create,
update, or delete on the audited subjects: `time-logs`, `leave-requests`,
`assignments`, `payroll-entries`, `availability`, `attendance-history`,
plus the RBAC/admin subjects `users`, `roles`, `permissions`,
`role-permissions`, `user-roles`, and `manager-branches`. This is a subset
of the row-scoped subjects enumerated in the `authorization` spec — not
every row-scoped subject is audited (e.g. `master-shifts` is row-scoped for
CASL filtering but not currently audited). `AuditLog` rows SHALL never be
updated or deleted by application code once written.

#### Scenario: Creating a leave request is audited
- **WHEN** an employee successfully creates a `LeaveRequest` via
  `POST /leave-requests`
- **THEN** an `AuditLog` row is written with `action: "create"`,
  `subject: "leave-requests"`, `entityId` equal to the new leave request's
  id, `actorId` equal to the caller's user id, and `after` capturing the
  created row.

#### Scenario: Updating a role's grants is audited
- **WHEN** an admin successfully assigns a permission to a role via
  `POST /role-permissions`
- **THEN** an `AuditLog` row is written with `subject: "role-permissions"`
  and `actorId` equal to the admin's user id.

#### Scenario: A failed mutation is not audited
- **GIVEN** a `POST /time-tracking` request that fails validation
- **WHEN** the request is rejected before any Prisma write occurs
- **THEN** no `AuditLog` row is written for that request.

#### Scenario: Assigning a role to a user is audited
- **WHEN** an admin successfully assigns a role to a user via
  `POST /users/:id/roles`
- **THEN** an `AuditLog` row is written with `subject: "user-roles"`,
  `entityId` equal to the target user's id, and `actorId` equal to the
  admin's user id.

#### Scenario: Assigning a managed branch is audited
- **WHEN** an admin successfully assigns a managed branch to a manager
- **THEN** an `AuditLog` row is written with `subject: "manager-branches"`,
  `entityId` equal to the target user's id, and `actorId` equal to the
  admin's user id.

### Requirement: Audit log is queryable via a paginated, filterable list endpoint
The system SHALL expose `GET /audit-logs`, gated by
`RequirePermissions({ action: 'read', subject: 'audit-logs' })`, supporting
filtering by `subject`, `actorId`, `entityId`, and a `createdAt` date range,
and returning results in reverse-chronological order with pagination.

#### Scenario: Filtering by subject
- **WHEN** an admin calls `GET /audit-logs?subject=leave-requests`
- **THEN** the response contains only audit log rows with
  `subject: "leave-requests"`.

#### Scenario: Filtering by actor
- **WHEN** an admin calls `GET /audit-logs?actorId=7`
- **THEN** the response contains only audit log rows with `actorId: 7`.

#### Scenario: Results are paginated and newest-first
- **GIVEN** more audit log rows exist than one page size
- **WHEN** an admin calls `GET /audit-logs` with no further filters
- **THEN** the first page's rows are ordered by `createdAt` descending, and
  a subsequent page can be requested without duplicating or skipping rows.

#### Scenario: Non-admin cannot read the audit log
- **GIVEN** a caller whose role does not grant `read`/`audit-logs`
- **WHEN** the caller calls `GET /audit-logs`
- **THEN** the system responds `403 Forbidden`.

### Requirement: Weekly schedule lifecycle actions are audited
In addition to the audited subjects above, the system SHALL record one `AuditLog` row when a week
is published (`subject: "schedule-weeks"`, `action: "publish"`, `entityId` = branch id, `after`
holding `weekStart`, the published master shift ids and `publishedAt`) and when a day or khung is
closed or reopened (`subject: "master-shifts"` / `"sub-shifts"`, `action: "close"` / `"reopen"`,
`entityId` = the row id, `before`/`after` = the row). Other master/sub shift mutations stay unaudited.

#### Scenario: Publishing a week is audited
- **WHEN** a manager publishes week 2026-12-07 of NVL and 7 days get `publishedAt`
- **THEN** exactly one `AuditLog` row is written with `subject: "schedule-weeks"`,
  `action: "publish"`, `entityId` equal to NVL's id and `after` listing the 7 master shift ids

#### Scenario: Publishing nothing is not audited
- **WHEN** a manager publishes a week whose days are all already published
- **THEN** no `AuditLog` row is written

#### Scenario: Closing a khung is audited
- **WHEN** a manager closes a sub shift via `PATCH /sub-shifts/:id/closed`
- **THEN** an `AuditLog` row is written with `subject: "sub-shifts"`, `action: "close"`,
  `entityId` equal to the sub shift id, and `before`/`after` showing `isClosed` false/true
