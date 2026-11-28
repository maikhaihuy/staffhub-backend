# Tasks

## 1. Shared helpers

- [x] 1.1 `src/modules/casl/scoped-write.ts`: `assertCanWrite(ability, action, subjectType, candidate)`
      (→ `ForbiddenException`) and `findInScopeOrThrow(...)` (scoped `findFirst` → `NotFoundException`).
      Verify: unit spec using the real `CaslAbilityFactory` with a Manager of branch 1 proving the
      candidate shapes from design D2 (direct `branchId`, `masterShift.branchId`,
      `subShift.masterShift.branchId`, `employeeBranches[]`) allow branch 1 and deny branch 2.

## 2. Templates and branch schedule config

- [x] 2.1 `master-shift-templates`, `sub-shift-templates`, `task-templates`: controllers pass
      `@CaslAbility()` to create/update/remove; create → `assertCanWrite` on `{ branchId }`;
      update/remove → `findInScopeOrThrow`; update changing `branchId` → `assertCanWrite` on the new
      branch. Verify: per-service unit tests (allowed, 403 create, 404 update/delete, 403 move).
- [x] 2.2 `branch-schedule-configs`: same pattern (create on `{ branchId }`, update/remove scoped;
      `branchId` is not updatable). Verify: unit tests.

## 3. Shifts, tasks, generation

- [x] 3.1 `master-shifts` create/update/remove: same pattern on `{ branchId }`. Verify: unit tests.
- [x] 3.2 `master-shifts` generate: `assertCanWrite(ability, 'generate', 'master-shifts',
      { branchId: template.branchId })`. Seed: Manager `generate` grant gets
      `{ branchId: { in: '$managedBranches' } }`. Verify: unit test (403 for other branch's template).
- [x] 3.3 `sub-shifts`: create checks `{ masterShift: { branchId } }` of the target master shift;
      update/remove scoped; moving to another master shift checks the new one. Verify: unit tests.
- [x] 3.4 `tasks`: create checks `{ masterShift: { branchId } }` or
      `{ subShift: { masterShift: { branchId } } }` depending on the parent; update/remove scoped;
      re-parenting checks the new parent. Verify: unit tests for both parent kinds.

## 4. Assignments and employees

- [x] 4.1 `assignments` create/update/remove: create checks
      `{ subShift: { masterShift: { branchId } } }` (sub shift already loaded in `validateCreate`);
      update/remove scoped; changing `subShiftId` checks the new sub shift. Audit logging unchanged.
      Verify: unit tests.
- [x] 4.2 `employees` create/update: for each `b` in `branchIds`, `assertCanWrite(ability, action,
      'employees', { employeeBranches: [{ branchId: b }] })`; update also requires the existing
      employee in `update` scope (404). Admin unaffected; self-profile route untouched.
      Verify: unit tests (`[1]` ok, `[1, 2]` → 403, update of branch-2-only employee → 404).

## 5. Payroll bonus

- [x] 5.1 Seed: Manager `payroll-entries` `update` grant gets the time-log → assignment → sub shift →
      master shift `branchId` condition; catalog map entry
      `'payroll-entries': ['timeLog.assignment.subShift.masterShift.branchId']`.
      `PayrollEntryService.updateBonus` looks the entry up with `findInScopeOrThrow(…, 'update', …)`.
      Verify: unit test (404 out of scope); `GET /permissions/catalog` lists the path.
      _2026-11-28: unit test passing; catalog entry added — confirm with the e2e/DB run._

## 6. End-to-end and docs

- [ ] 6.1 Extend `test/rbac-multi-role-managed-branches.e2e-spec.ts` (or a new
      `test/manager-write-scoping.e2e-spec.ts`): Manager of branch A gets 403 creating and 404
      updating/deleting branch B's master shift template, sub shift template, master shift, sub
      shift, task, assignment and schedule config; 403 generating from B's template; 403 creating
      an employee in `[A, B]`; 404 bonus on a B payroll entry; the same calls succeed for branch A
      and for Admin. Verify: `pnpm test:e2e manager-write-scoping` (or the extended spec) passes.
      _2026-11-28: new spec `test/manager-write-scoping.e2e-spec.ts` written and type-checks; not
      run yet (needs a seeded DB)._
- [x] 6.2 `CLAUDE.md` Authorization section: services MUST enforce conditional grants on writes via
      `scoped-write.ts` (not only reads). Verify: `pnpm build`, `pnpm lint`, `pnpm test` pass.
      _2026-11-28: build tsc clean, lint clean on changed files, 446/446 unit tests._

## Workflow follow-up

- After deploy: re-run `pnpm db:seed` (or update the Manager `generate`/`payroll-entries:update`
  conditions) on the deployed database.
- Update `staffhub-docs` backlog B14 → done.
