# Spec Delta

## Purpose
Lets a branch define different master shift templates for different weekdays (for example
Tân Tạo's weekday, Saturday and Sunday khung sets), so a week can later be generated from the
template that applies to each day.

## ADDED Requirements

### Requirement: Master shift templates declare the weekdays they apply to
A master shift template SHALL carry a non-empty set of weekdays it applies to, using `0` for
Sunday through `6` for Saturday, with no duplicates. Create and update requests SHALL accept
`daysOfWeek`; when omitted on create it SHALL default to all seven days. Responses SHALL include
`daysOfWeek` sorted ascending. Templates that existed before this change SHALL apply to all seven
days.

#### Scenario: Create a template for Saturday only
- **WHEN** a manager creates a master shift template for their branch with `daysOfWeek: [6]`
- **THEN** the template is created and returned with `daysOfWeek: [6]`

#### Scenario: Default to every day
- **WHEN** a manager creates a master shift template without `daysOfWeek`
- **THEN** the template is returned with `daysOfWeek: [0, 1, 2, 3, 4, 5, 6]`

#### Scenario: Invalid weekday values are rejected
- **WHEN** a request sends `daysOfWeek` that is empty, contains a duplicate, or contains a value
  outside `0`–`6`
- **THEN** the system responds `400` with a field error on `daysOfWeek`

### Requirement: A branch has at most one active template per weekday
The system SHALL reject creating, updating or re-activating a master shift template when it
would leave two `ACTIVE` templates of the same branch sharing a weekday. Templates with any other
status SHALL NOT take part in this check.

#### Scenario: Overlapping active templates are rejected
- **GIVEN** branch Tân Tạo has an `ACTIVE` template "T2–T6" with `daysOfWeek: [1, 2, 3, 4, 5]`
- **WHEN** a manager creates another `ACTIVE` template for Tân Tạo with `daysOfWeek: [5, 6]`
- **THEN** the system responds `400` with a field error on `daysOfWeek` naming the conflicting
  template and weekday

#### Scenario: Non-overlapping templates are accepted
- **GIVEN** the "T2–T6" template above
- **WHEN** a manager creates `ACTIVE` templates "T7" with `[6]` and "CN" with `[0]`
- **THEN** both are created

#### Scenario: Inactive templates do not conflict
- **GIVEN** an `INACTIVE` template for the branch with `daysOfWeek: [0]`
- **WHEN** a manager creates an `ACTIVE` template with `daysOfWeek: [0]`
- **THEN** it is created; re-activating the old one afterwards is rejected with `400`
