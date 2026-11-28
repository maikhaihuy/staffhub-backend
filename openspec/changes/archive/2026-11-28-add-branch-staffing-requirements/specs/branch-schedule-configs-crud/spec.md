# Spec Delta

## ADDED Requirements

### Requirement: Branch schedule config limits khung per employee per day
`BranchScheduleConfig` SHALL accept and return an optional `maxKhungPerDay` (integer ≥ 1, `null`
means no limit): the most sub shifts one employee may be assigned at that branch on one work
date. This change only stores the value; enforcing or warning on it is defined by the scheduling
validation capability.

#### Scenario: Set the NVL limit
- **WHEN** a manager updates NVL's schedule config with `maxKhungPerDay: 2`
- **THEN** the config is returned with `maxKhungPerDay: 2`

#### Scenario: Invalid limit
- **WHEN** a request sends `maxKhungPerDay: 0`
- **THEN** the system responds `400` with a field error on `maxKhungPerDay`
