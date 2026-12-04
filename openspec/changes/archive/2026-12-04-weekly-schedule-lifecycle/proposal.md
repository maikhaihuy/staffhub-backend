# Proposal

## Why

The manager runs the same weekly loop in the sheet: open the week for registration, let staff
register until the end of Saturday, build the plan on Sunday and mark it **Đã chốt**; staff only see
Đã chốt days, and whole days (**Đóng cửa**) or single khung (**Nghỉ**) can be switched off
(`staffhub-docs/briefs/P2-weekly-schedule-lifecycle.md`, QĐ-08/19/26/30/34/37). StaffHub can only
generate one day from one template per call and has no draft/published state and no closed flags,
so the manager cannot run the week in StaffHub. This is P2a of that brief (items 1–6); P2b
(`availability-deadline-and-planned-window`) builds on it.

## What Changes

- Schema: `MasterShift.publishedAt DateTime?` (null = Nháp), `MasterShift.isClosed Boolean @default(false)`,
  `SubShift.isClosed Boolean @default(false)`. `status` is untouched. No backfill: existing rows
  become unpublished.
- `POST /schedules/weeks { branchId, weekStart, masterShiftTemplateId? }` opens a week: Monday–Sunday
  from the branch's template, skipping dates on which the branch already has any master shift,
  created unpublished. Idempotent. Returns the week payload.
- `GET /schedules/weeks/:weekStart?branchId=` returns the week for planning: days → khung →
  assignments + availabilities, with `publishedAt`, `isClosed` and `registrationClosed`
  (deadline = Sunday 00:00 shop time before the week, from `availabilityCloseHoursBefore`, default 24 h).
- `POST /schedules/weeks/:weekStart/publish?branchId=` stamps `publishedAt` on every unpublished
  day of the week, one audit row.
- `PATCH /master-shifts/:id/closed` and `PATCH /sub-shifts/:id/closed { isClosed }`: audited,
  branch-scoped, `409` while the day/khung still has assignments; reopening always allowed.
  `POST/PATCH /assignments` onto a closed day/khung → `409`.
- **BREAKING (behaviour)**: an `Employee` no longer sees assignments of unpublished days in
  `GET /assignments` and `GET /assignments/:id` — their own included — and their own availability
  shows `REGISTERED` instead of `ASSIGNED` until the day is published. Day/khung structure and
  closed flags stay visible. Needs a re-seed.
- `MasterShift` responses gain `publishedAt`, `isClosed`; `SubShift` responses gain `isClosed`.
  These fields are not accepted by the generic create/update DTOs.
- New permission `publish` on `master-shifts` (Admin; Manager scoped to managed branches).

## Capabilities

### New Capabilities
- `weekly-schedule-lifecycle`: opening, reading and publishing a branch's week, closing days and
  khung, the registration deadline flag, and hiding unpublished assignments from staff.

### Modified Capabilities
- `audit-log`: publishing a week and closing/reopening a day or khung are audited.
- `managed-branch-scoping`: opening, reading and publishing a week, and closing a day or khung,
  respect the Manager's managed branches.

## Impact

- `prisma/schema.prisma` + one additive migration.
- New `src/modules/schedules/`; `master-shifts` (generation extracted for reuse, closed endpoint,
  response fields), `sub-shifts` (closed endpoint, response field), `assignments` (closed check),
  `availability` (status masking), new `src/common/helpers/schedule.helper.ts` (shop "now", week, deadline helpers).
- `prisma/seed.ts`: new `publish` permission and grants; Employee `read:assignments` condition
  gains "day is published". Re-seed needed.
- Frontend (P2/P3-FE) consumes the new endpoints; current staff screens keep working but show no
  assignments until a week is published.
