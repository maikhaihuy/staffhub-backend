# Spec Delta

## ADDED Requirements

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
