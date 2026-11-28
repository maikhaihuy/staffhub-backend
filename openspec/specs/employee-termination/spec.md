# Employee Termination Specification

## Purpose

Records when an employee stops working, so scheduling can stop offering them from that date
while their history and payroll stay intact.

## Requirements

### Requirement: Employees can have a termination date
Employee create and update requests SHALL accept an optional `terminationDate` (calendar date):
the first day the employee no longer works. Sending `null` on update SHALL clear it. Employee
responses SHALL include `terminationDate` (`null` when not set). Setting it SHALL NOT delete or
alter the employee, their user account, branches, assignments, time logs or payroll entries.

#### Scenario: Record a leaving employee
- **WHEN** a manager updates employee "Un" with `terminationDate: "2026-12-15"`
- **THEN** the employee is returned with `terminationDate` `2026-12-15` and all existing
  assignments and payroll entries remain

#### Scenario: Clear a termination date
- **WHEN** a manager updates the employee with `terminationDate: null`
- **THEN** the employee is returned with `terminationDate: null`

### Requirement: Termination date cannot precede the start date
A `terminationDate` SHALL NOT be earlier than the employee's `probationStartDate` or
`officialStartDate` when those are set (in the request or already stored).

#### Scenario: Termination before the start date is rejected
- **GIVEN** an employee with `officialStartDate` `2026-10-12`
- **WHEN** a request sets `terminationDate: "2026-10-01"`
- **THEN** the system responds `400` with a field error on `terminationDate`
