# Leave Requests Specification

## Purpose

Defines how a leave request is filed and decided: staff file for their own shift without naming
a replacement, and only an approver may name, change or clear the replacement (decision D9).

## Requirements

### Requirement: A leave request's replacement is optional

The system SHALL accept a leave request without a replacement employee. `POST /api/leave-requests`
SHALL treat `replacementEmployeeId` as optional, and leave request responses SHALL return
`replacementEmployeeId: null` (and no `replacementEmployee`) when none is set. A leave request
with no replacement MAY be approved.

#### Scenario: Staff file a leave request without a replacement

- **GIVEN** a caller holding the seeded `Employee` role, linked to employee E1, and E1's
  assignment A
- **WHEN** the caller posts a leave request for A with only `assignmentId`,
  `absenceEmployeeId` and optionally `reason`
- **THEN** the leave request is created with `status: PENDING` and
  `replacementEmployeeId: null`.

#### Scenario: Approver approves without a replacement

- **GIVEN** a pending leave request with no replacement, and a `Manager` holding `update` and
  `approve` on it
- **WHEN** the manager updates its `status` to `APPROVED` without sending
  `replacementEmployeeId`
- **THEN** the leave request is `APPROVED` with `replacementEmployeeId: null`.

### Requirement: Only an approver may name or clear the replacement

The system SHALL require `approve:leave-requests` on the concrete leave request (checked against
its fields and its assignment's branch) before a write sets `replacementEmployeeId` — on
`POST /api/leave-requests` when the field is present, and on `PUT /api/leave-requests/:id` when
the field is sent (a value or `null`); otherwise `403 Forbidden`. On `PUT`, `null` clears the
replacement and an omitted field leaves it unchanged. A named replacement MUST exist
(`404 Not Found`) and MUST differ from the absent employee (`400 Bad Request`).

#### Scenario: Staff cannot name a replacement

- **GIVEN** a caller holding the seeded `Employee` role (no `approve:leave-requests`), linked to
  employee E1, and E1's assignment A
- **WHEN** the caller posts a leave request for A with `replacementEmployeeId` = E2
- **THEN** the system responds `403 Forbidden` and no leave request is created.

#### Scenario: Approver sets the replacement later

- **GIVEN** a pending leave request for E1 with no replacement, and a `Manager` holding `update`
  and `approve` on it
- **WHEN** the manager updates it with `replacementEmployeeId` = E2
- **THEN** the leave request's replacement is E2
- **AND WHEN** the manager updates it with `replacementEmployeeId: null`
- **THEN** the leave request's replacement is cleared.

#### Scenario: Non-approver cannot change the replacement

- **GIVEN** a caller holding `update` but not `approve` on a pending leave request
- **WHEN** the caller updates it with `replacementEmployeeId` set to an employee or to `null`
- **THEN** the system responds `403 Forbidden` and the replacement is unchanged, while editing
  `reason` or `note` alone still succeeds.

#### Scenario: Replacement must be a different, existing employee

- **WHEN** an approver names the absent employee as replacement, or an employee id that does
  not exist
- **THEN** the system responds `400 Bad Request` or `404 Not Found` respectively.
