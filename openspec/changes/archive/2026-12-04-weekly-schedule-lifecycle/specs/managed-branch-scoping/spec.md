# Spec Delta

## ADDED Requirements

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
