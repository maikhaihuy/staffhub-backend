## Why

`MasterShiftsService.generateFromTemplate()` combined the work date with the template's
`@db.Time` values using `Date#setHours`/`getHours`, i.e. the **server process timezone**.
StaffHub's shift times follow an implicit "floating wall-clock" convention: shop-local times
(Asia/Ho_Chi_Minh) encoded in the UTC components of a `Date` (`"08:00"` → `…T08:00:00.000Z`),
which is how templates are written (`getTimeFromString` in the frontend) and how every screen
renders them (`getUTCHours()`).

The old code only honored that convention when the process ran in UTC (Railway). On a UTC+7 host
— e.g. a developer Mac running `pnpm start:dev` — a 08:00 template generated a 15:00 shift. This
was proven by the new unit test: it passes on the old code under `TZ=UTC` and fails under
`TZ=Asia/Ho_Chi_Minh`. The upcoming weekly roster generation (Manager sheet-parity plan, P2)
generates 7 days × N khung at once, so this must be timezone-independent first.

Existing data generated on Railway already follows the convention — **no data migration**.

## What Changes

- New `src/common/helpers/shift-time.helper.ts` documenting the convention, with
  `toWorkDate()` (normalize to UTC midnight of the calendar date; accepts `YYYY-MM-DD`) and
  `combineWorkDateAndTime()` (UTC components only).
- `generateFromTemplate()` uses these helpers; the private `combineDateAndTemplateTime()` is removed.
- Unit tests for the helper and for generation, green under `TZ=UTC`, `TZ=Asia/Ho_Chi_Minh` and
  `TZ=America/Los_Angeles`.

## Out of scope (follow-ups)

- `AssignmentsService.checkIn()/checkOut()` default to `new Date()` — a real instant, not a
  floating wall-clock time — so a check-in at 08:00 in Vietnam would render as 01:00. Not
  urgent: employee check-in is not used yet (Manager parity plan, D3). Must be fixed before
  check-in ships, or by the manager actual-hours change (P4), which writes wall-clock times.
- `AvailabilityController.findAll()` and `src/common/helpers/date.helper.ts` (currently unused)
  compute week boundaries with `setHours`; correct on UTC hosts only. Fix after
  `expose-manager-availability-view` is merged (it touches the same controller), reusing this helper.

## Capabilities

**New:** `shift-time-convention`.
