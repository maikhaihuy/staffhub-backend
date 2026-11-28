# Shift Time Convention Specification

## Purpose

Define how shift times are represented so that templates, generated dated shifts, and every
screen that renders them agree on the same shop-local wall-clock time, regardless of the
timezone the backend process runs in.

## Requirements

### Requirement: Shift times are floating shop-local wall-clock times
The system SHALL store and return every shift time (template `startTime`/`endTime`, and dated
`MasterShift`/`SubShift` `startTime`/`endTime`) as the shop-local wall-clock time
(Asia/Ho_Chi_Minh) encoded in the UTC components of the timestamp, and SHALL compute dated shift
times without depending on the server process timezone.

#### Scenario: Generated shift keeps the template wall-clock time
- **GIVEN** a master shift template 08:00–21:30 with a sub-shift template 16:00–21:30
- **WHEN** a manager calls `POST /api/master-shifts/generate` with `workDate: "2026-11-30"`
- **THEN** the created master shift has `workDate` `2026-11-30`, `startTime`
  `2026-11-30T08:00:00.000Z`, `endTime` `2026-11-30T21:30:00.000Z`, and the sub shift
  `2026-11-30T16:00:00.000Z`–`2026-11-30T21:30:00.000Z`

#### Scenario: Result is identical on any server timezone
- **GIVEN** the same template and work date
- **WHEN** the backend process runs with `TZ=UTC`, `TZ=Asia/Ho_Chi_Minh` or any other timezone
- **THEN** the generated times are exactly the ones above
