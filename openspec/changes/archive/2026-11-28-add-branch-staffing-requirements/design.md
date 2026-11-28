# Design

## Context

See `proposal.md` for motivation. Relevant current state (`develop` @ `d758d12`):

- `MasterShiftTemplate` (no weekday dimension) → `SubShiftTemplate` (`maxAssignments`, rendered by the frontend as an
  "Over capacity" ceiling) → `POST /master-shifts/generate` copies template values into a dated
  `MasterShift` / `SubShift` using `shift-time.helper.ts` (floating wall-clock convention).
- Scheduling subjects with a direct `branchId` get the Manager grant
  `{ branchId: { in: '$managedBranches' } }` from `SCHEDULING_SUBJECTS` in `prisma/seed.ts`,
  and `MANAGED_BRANCHES_SCOPABLE_SUBJECT_FIELDS` documents them for `GET /permissions/catalog`.
- Existing scheduling services scope **reads** with `accessibleWhere`, but their create/update/
  delete paths do not check the managed branch (found while writing this design — see Risks).

## Goals / Non-Goals

**Goals:** store and validate the branch configuration P2/P3 need; keep every existing request
and response working unchanged.

**Non-Goals:**
- Choosing the template for a date, generating a week, or computing warnings (P2, P3).
- Enforcing `requiredHeadcount`, `maxKhungPerDay` or `terminationDate` when assigning (P3 makes
  them warnings, never hard blocks).
- Tân Tạo pay presets (30k/h, PC 20k) — moved to P5 (payroll), where they are used.
- Seeding real NVL/Tân Tạo data (P6 import).
- Fixing branch scoping of writes for the other scheduling subjects (separate change, see Risks).

## Decisions

### D1. Templates stay weekday-agnostic (no weekday on templates)
One master shift template serves every day of a branch, as today. Considered and dropped with the
user (2026-11-28): a weekday list per template, and one template per weekday. Cost accepted: Tân
Tạo's fixed weekend differences (TT-04: T7 has no Tối, CN has no Chiều and a 9:00 Giữa) are
corrected by the manager on each generated week in P2 (close a khung, adjust times) instead of
being generated correctly. Revisit if that weekly correction proves tedious during the parallel run.

### D2. `requiredHeadcount` is a new nullable column; `maxAssignments` unchanged
On `SubShiftTemplate` and `SubShift`, `Int?`, ≥ 1, `≤ maxAssignments` when both set (checked
against the merged request + stored values on update). Generation copies it like
`maxAssignments`. *Alternative rejected by the user:* reinterpreting `maxAssignments` as the
minimum would silently flip the meaning of existing data and the frontend's "Over capacity" badge.

### D3. `CoverageRequirement` as its own module
Table `coverage_requirements`: `id`, `branchId` (FK, cascade), `daysOfWeek Int[]` (`0` = Sunday … `6` = Saturday, matching
`Date#getUTCDay()` on floating work dates), `startTime @db.Time`, `endTime @db.Time`, `minHeadcount Int`, `note String?`, audit columns,
`@@index([branchId])`. Times are floating wall-clock values (same as templates); validation uses
UTC components only. Module follows `src/modules/employees/` conventions (service/controller/
mapper/types/dto). Writes are branch-checked properly from the start: `create` uses an
instance-level `ability.can('create', subject('coverage-requirements', { branchId }))` → `403`;
`update`/`remove` look the row up through `accessibleWhere(ability, 'update'|'delete')` → `404`
when out of scope (the project's not-found-for-out-of-scope convention).
*Alternative rejected by the user:* splitting Sunday into extra khung (would make Sunday
registration and scheduling differ from every other day).

### D4. `maxKhungPerDay` on `BranchScheduleConfig`
`Int?`, ≥ 1, `null` = no limit. It is branch policy, like the existing availability-window fields.

### D5. `Employee.terminationDate` as a `@db.Date`
`DateTime? @db.Date`, the first day not worked (QĐ-24 wording: "từ ngày đó trở đi"). Normalised
with `toWorkDate()` from `shift-time.helper.ts` so `"2026-12-15"` is stored as that calendar date
on any server timezone. Validated against `probationStartDate`/`officialStartDate` (merged request
+ stored values). No effect on the linked `User`: login stays as is; deactivation is a separate
admin action. *Alternative rejected by the user:* per-branch end date on `EmployeeBranch`.

### D6. Permissions
Add `'coverage-requirements'` to `SCHEDULING_SUBJECTS` in `prisma/seed.ts` (Manager CRUD scoped by
`branchId`, Employee read, Admin via `manage`/`all`) and `'coverage-requirements': ['branchId']`
to `MANAGED_BRANCHES_SCOPABLE_SUBJECT_FIELDS`. Not an audited subject (same as other
template/config subjects).

## Risks / Trade-offs

- [A branch may already have several `ACTIVE` templates] → nothing here depends on there being
  one; P2's week generation takes the template to use as an explicit parameter.
- [Writes to `master-shift-templates`, `sub-shift-templates`, `task-templates`, `master-shifts`,
  `sub-shifts`, `tasks`, `branch-schedule-configs` are not branch-checked: a Manager can edit
  another branch's rows by id] → out of scope here to keep this change reviewable; tracked as
  backlog B14 for its own change `scope-scheduling-writes-to-managed-branches`, recommended right
  after this one and before managers use the system for real (parallel run).
- [`requiredHeadcount` vs `maxAssignments` may confuse frontend authors] → response DTO and
  Swagger descriptions spell out "minimum (định mức)" vs "ceiling".

## Migration Plan

One Prisma migration, additive only: nullable columns `requiredHeadcount` (×2),
`maxKhungPerDay`, `terminationDate`, and the new table. Deploy with
`pnpm db:deploy`; re-run the seed (or insert the two `RolePermission` rows) on deployed databases
so Manager/Employee get the `coverage-requirements` grants. Rollback: revert the migration — no
existing column is altered.
