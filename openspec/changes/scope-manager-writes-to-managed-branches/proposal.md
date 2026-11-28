# Proposal

## Why

The seeded Manager role's grants on scheduling subjects, `assignments` and `employees` already
carry `$managedBranches` conditions, but the services only apply them to **reads**. Create,
update and delete look rows up by id and never check the caller's ability against the row or the
target branch, so a Manager of NVL can edit or delete Tân Tạo's templates, shifts, tasks,
assignments and schedule config by id, create employees in branches they don't manage, generate
shifts from another branch's template, and set a bonus on another branch's payroll entry. This
must be closed before managers use StaffHub for real during the one-month parallel run
(`staffhub-docs` backlog B14).

## What Changes

- Every write path of `master-shift-templates`, `sub-shift-templates`, `task-templates`,
  `master-shifts` (including `POST /master-shifts/generate`), `sub-shifts`, `tasks`,
  `branch-schedule-configs`, `assignments` and `employees` checks the caller's CASL
  ability:
  - **create** (and generate): the new row's branch must be allowed → otherwise `403`.
  - **update / delete**: the existing row must be in scope for that action → otherwise
    `404` (project convention: out-of-scope rows look like missing rows); an update that moves a
    row to another branch must also be allowed for the new branch → otherwise `403`.
- `employees` create/update: every branch in `branchIds` must be one the Manager manages
  (user decision 2026-11-28), not just one of them → otherwise `403`.
- `payroll-entries` bonus update: Manager's grant becomes scoped to the entry's branch
  (time log → assignment → sub shift → master shift); out-of-scope entry → `404`.
- `master-shifts` `generate`: Manager's grant becomes scoped by `branchId`, checked against the
  template's branch.
- Admin (`manage`/`all`) and every read path are unchanged.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `managed-branch-scoping`: the Manager's branch conditions are enforced on writes (create,
  update, delete, generate), not only on reads; adds scoped grants for
  `payroll-entries` (bonus) and `master-shifts` (generate); employee branch assignment requires
  every branch to be managed.

## Impact

- Services and controllers of the 9 modules above, plus `payroll-entries` (controllers pass
  `@CaslAbility()` to write methods).
- New shared helper in `src/modules/casl/` for "assert can on candidate row" and "find in scope
  or 404".
- `prisma/seed.ts` (conditions on `payroll-entries:update` and `master-shifts:generate`),
  `permission-condition.helper.ts` (catalog). Deployed databases need the seed re-run (or the two
  `RolePermission.condition` rows updated).
- No schema change, no migration. Behaviour change only for Managers acting outside their
  branches — previously allowed, now `403`/`404`.
- Frontend: no code change expected (it already only offers the manager's own branches); any
  call that hits another branch will now fail instead of silently succeeding.
