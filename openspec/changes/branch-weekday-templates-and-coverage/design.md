# Design

## Context

See `proposal.md` for motivation. Relevant current state (`develop` @ `d758d12`):

- `MasterShiftTemplate` → `SubShiftTemplate` (`maxAssignments`, rendered by the frontend as an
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

### D1. `daysOfWeek Int[]` on `MasterShiftTemplate`, `0` = Sunday
Postgres `integer[]`, `@default([0,1,2,3,4,5,6])`, so existing rows apply to every day without a
backfill. `0` = Sunday matches `Date#getUTCDay()`, which P2 will call on floating work dates.
*Alternatives:* a bitmask `Int` (compact but unreadable in responses and SQL); a join table
`MasterShiftTemplateWeekday` (normalised but heavy for 7 fixed values; nothing queries by weekday
except P2's per-branch lookup over a handful of rows).

### D2. One active template per weekday, checked in the service
On create, update (any of `daysOfWeek`, `status`, `branchId`) and re-activation, load the branch's
other `ACTIVE` templates and reject an intersection with `FieldValidationException('daysOfWeek', …)`
naming the template and weekday. A DB exclusion constraint on array overlap would need a raw SQL
migration (`EXCLUDE USING gist` + `btree_gist`) for a rule that only matters on rare admin edits;
a race between two simultaneous template edits is acceptable at this scale.

### D3. `requiredHeadcount` is a new nullable column; `maxAssignments` unchanged
On `SubShiftTemplate` and `SubShift`, `Int?`, ≥ 1, `≤ maxAssignments` when both set (checked
against the merged request + stored values on update). Generation copies it like
`maxAssignments`. *Alternative rejected by the user:* reinterpreting `maxAssignments` as the
minimum would silently flip the meaning of existing data and the frontend's "Over capacity" badge.

### D4. `CoverageRequirement` as its own module
Table `coverage_requirements`: `id`, `branchId` (FK, cascade), `daysOfWeek Int[]`,
`startTime @db.Time`, `endTime @db.Time`, `minHeadcount Int`, `note String?`, audit columns,
`@@index([branchId])`. Times are floating wall-clock values (same as templates); validation uses
UTC components only. Module follows `src/modules/employees/` conventions (service/controller/
mapper/types/dto). Writes are branch-checked properly from the start: `create` uses an
instance-level `ability.can('create', subject('coverage-requirements', { branchId }))` → `403`;
`update`/`remove` look the row up through `accessibleWhere(ability, 'update'|'delete')` → `404`
when out of scope (the project's not-found-for-out-of-scope convention).
*Alternative rejected by the user:* splitting Sunday into extra khung (would make Sunday
registration and scheduling differ from every other day).

### D5. `maxKhungPerDay` on `BranchScheduleConfig`
`Int?`, ≥ 1, `null` = no limit. It is branch policy, like the existing availability-window fields.

### D6. `Employee.terminationDate` as a `@db.Date`
`DateTime? @db.Date`, the first day not worked (QĐ-24 wording: "từ ngày đó trở đi"). Normalised
with `toWorkDate()` from `shift-time.helper.ts` so `"2026-12-15"` is stored as that calendar date
on any server timezone. Validated against `probationStartDate`/`officialStartDate` (merged request
+ stored values). No effect on the linked `User`: login stays as is; deactivation is a separate
admin action. *Alternative rejected by the user:* per-branch end date on `EmployeeBranch`.

### D7. Permissions
Add `'coverage-requirements'` to `SCHEDULING_SUBJECTS` in `prisma/seed.ts` (Manager CRUD scoped by
`branchId`, Employee read, Admin via `manage`/`all`) and `'coverage-requirements': ['branchId']`
to `MANAGED_BRANCHES_SCOPABLE_SUBJECT_FIELDS`. Not an audited subject (same as other
template/config subjects).

## Risks / Trade-offs

- [Existing branches already have several `ACTIVE` templates, which all default to every day and
  therefore "overlap"] → the migration does not reject existing data; the check only runs on
  writes. Before P2, a manager must set `daysOfWeek` or deactivate extra templates; P2 will fail
  loudly (not guess) when a date matches more than one template.
- [Writes to `master-shift-templates`, `sub-shift-templates`, `task-templates`, `master-shifts`,
  `sub-shifts`, `tasks`, `branch-schedule-configs` are not branch-checked: a Manager can edit
  another branch's rows by id] → out of scope here to keep this change reviewable; tracked as
  backlog B14 for its own change `scope-scheduling-writes-to-managed-branches`, recommended right
  after this one and before managers use the system for real (parallel run).
- [`requiredHeadcount` vs `maxAssignments` may confuse frontend authors] → response DTO and
  Swagger descriptions spell out "minimum (định mức)" vs "ceiling".

## Migration Plan

One Prisma migration, additive only: two nullable columns (`requiredHeadcount`), one defaulted
array column (`daysOfWeek`), `maxKhungPerDay`, `terminationDate`, and the new table. Deploy with
`pnpm db:deploy`; re-run the seed (or insert the two `RolePermission` rows) on deployed databases
so Manager/Employee get the `coverage-requirements` grants. Rollback: revert the migration — no
existing column is altered.
