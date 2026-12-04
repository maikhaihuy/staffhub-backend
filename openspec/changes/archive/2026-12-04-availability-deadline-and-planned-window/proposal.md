# Proposal

## Why

P2a (`weekly-schedule-lifecycle`) lets the manager open, publish and close a week, but staff
registration still ignores all of it: an employee can register after the Saturday deadline
(QĐ-19), on a Nghỉ khung or Đóng cửa day (QĐ-08, QĐ-34), and on a branch they don't work at
(spec-04). The manager also cannot record that someone works only part of a khung (`10-12`, D1),
so the plan loses what staff registered. This is P2b of `staffhub-docs/briefs/P2-weekly-schedule-lifecycle.md`
(Scope items 7–8), built on P2a's `isClosed` flags and deadline helpers.

## What Changes

- Staff registration (`POST/PATCH/DELETE /availability`, the caller's own registrations) is
  rejected after the week's registration deadline (`409`, Vietnamese message,
  `details.code: REGISTRATION_CLOSED`). The deadline is the same one the week payload already shows.
- `POST/PATCH /availability` on a closed khung or closed day → `409` (`details.code: SHIFT_CLOSED`).
- `POST /availability` on a khung whose branch is not one of the caller's branches → `403`
  (`details.code: BRANCH_NOT_MEMBER`) (spec-04).
- **BREAKING (API)**: `status` is removed from the create/update availability bodies (sending it →
  `400`). A registration is always created `REGISTERED`; only assigning changes it to `ASSIGNED`.
  Withdrawing is `DELETE`. The frontend does not send `status` today.
- Schema: `Assignment.plannedStartTime / plannedEndTime DateTime?` (floating wall-clock; null =
  whole khung). Additive migration, no backfill.
- `POST/PATCH /assignments` accept `plannedStartTime/plannedEndTime`: both or neither, start <
  end, inside the khung (`400`); `null` for both on `PATCH` clears it. Created from an availability
  with a custom window and no planned times in the body → the window is copied. Moving an
  assignment to another khung without new times clears the window.
- Assignment responses and the week payload's assignment entries gain `plannedStartTime/plannedEndTime`.

## Capabilities

### New Capabilities
- none

### Modified Capabilities
- `weekly-schedule-lifecycle`: adds staff registration rules (deadline, closed khung/day, branch
  membership, no client-set status) and the planned window of an assignment. ADDED requirements
  only; P2a's requirements are unchanged.

## Impact

- Code: `src/modules/availability/` (service, controller, DTOs), `src/modules/assignments/`
  (service, DTOs, mapper), `src/modules/schedules/` (mapper, DTO), `src/common/helpers/schedule.helper.ts`
  (week-of-date helper, messages).
- Schema: `prisma/schema.prisma` + migration `…_add_assignment_planned_window`.
- Seed: none (no new permission or condition).
- API (for Pippo, via Blaise): new 403/409 errors on `/availability` writes with `details.code`;
  `status` no longer accepted on `/availability`; planned window fields on `/assignments` and in
  `GET /schedules/weeks/:weekStart`.
