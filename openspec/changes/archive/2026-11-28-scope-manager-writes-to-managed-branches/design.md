# Design

## Context

See `proposal.md` - Why. Current state on `develop` @ `d758d12`:

- `CaslAbilityFactory` already builds Manager rules with `$managedBranches` conditions
  (`prisma/seed.ts`): direct `branchId` for templates, master shifts and branch schedule configs;
  relation chains for `sub-shifts` (`masterShift.is.branchId`), `tasks` (OR of master shift /
  sub shift → master shift), `assignments` (`subShift.is.masterShift.is.branchId`) and
  `employees` (`employeeBranches.some.branchId`).
- Services use `accessibleWhere(ability, 'read', SUBJECT)` for reads only. Writes use
  `findUnique`/`update`/`delete` by id. `@RequirePermissions` only checks the action/subject
  type, so a conditional grant passes the guard for any row.
- Precedents for doing it right: `AvailabilityService.remove()` (instance check → 404) and
  `CoverageRequirementsService` (P1: create → 403, update/delete via scoped lookup → 404).

## Goals / Non-Goals

**Goals:** enforce the existing Manager conditions on every write of the listed subjects, with
one shared pattern and tests proving the cross-branch cases.

**Non-Goals:**
- `leave-requests`, `time-logs`, `attendance-history` grants (still unconditioned, backlog B4;
  `time-logs`/`attendance-history` are handled with P4).
- `branches`, `employee-hourly-rates`, `pay-periods` (Manager has read-only or no access there).
- Business rules such as "an assigned employee must work at the shift's branch" (scheduling
  validation, P3).
- `tasks` `complete` — an employee action already gated by the checkout task gate; Manager's
  `complete` grant stays unconditioned.
- `coverage-requirements` — already enforced by P1 (`add-branch-staffing-requirements`).
- Changing any read path or Admin behaviour.

## Decisions

### D1. Two helpers in `src/modules/casl/scoped-write.ts`
- `assertCanWrite(ability, action, subjectType, candidate)` — `ability.can(action,
  subject(subjectType, candidate))`, else `ForbiddenException`. Used for create/generate and for
  the *target* of a move on update.
- `findInScopeOrThrow(delegate, id, ability, action, subjectType, include?)` — `findFirst({ where:
  { id, AND: [accessibleWhere(ability, action, subjectType)] } })`, else `NotFoundException`
  (same message as the current not-found path). Used for update/delete.
*Why:* one pattern across 9 modules, mirrors the two precedents above, and keeps the per-service
diff small. *Alternative:* a generic guard/interceptor that loads rows by route param — rejected:
each subject reaches its branch differently (direct, via parent, via two hops), and the services
already load parents to validate them.

### D2. Candidate objects carry the relation shape the condition expects
Instance checks run against the condition as written, so candidates are built with the same
nesting, from parents the service already loads for validation:
- `sub-shifts`: `{ masterShift: { branchId } }`
- `tasks`: `{ masterShift: { branchId } }` or `{ subShift: { masterShift: { branchId } } }`
- `assignments`: `{ subShift: { masterShift: { branchId } } }`
- `employees`: `{ employeeBranches: [{ branchId }, …] }` — but see D3
- `payroll-entries`: checked via `findInScopeOrThrow` only (no create path for Manager).
`@casl/prisma` evaluates `is`/`some` on these plain objects (CLAUDE.md: nested conditions must use
`is`); unit tests use the real `CaslAbilityFactory` to prove it for each shape.

### D3. Employees: every target branch must be managed
The stored condition (`some`) is right for *reading* an employee, but for *assigning* branches
the user chose "every branch must be managed". Implement as a check per branch:
`assertCanWrite(ability, action, 'employees', { employeeBranches: [{ branchId: b }] })` for each
`b` in `branchIds`. Update additionally requires the existing employee to be in `update` scope
(404). Admin passes trivially (`manage`/`all`).

### D4. Seed: two grants gain conditions
- `master-shifts` `generate` → `{ branchId: { in: '$managedBranches' } }`; checked against
  `{ branchId: template.branchId }`.
- `payroll-entries` `update` →
  `{ timeLog: { is: { assignment: { is: { subShift: { is: { masterShift: { is: { branchId: { in: '$managedBranches' } } } } } } } } } }`,
  plus `'payroll-entries': ['timeLog.assignment.subShift.masterShift.branchId']` in
  `MANAGED_BRANCHES_SCOPABLE_SUBJECT_FIELDS` (catalog).

### D5. Status codes
Create/generate/move out of scope → `403` (the caller named a branch they can't use). Existing
row out of scope → `404` (don't reveal it exists). Matches `coverage-requirements` and
`availability`.

## Risks / Trade-offs

- [A frontend flow that relied on cross-branch writes breaks] → none known: the manager screens
  only list managed branches; Admin keeps full access.
- [Deployed DB keeps the old, unconditioned `generate`/`payroll-entries:update` rows until
  re-seeded] → called out in Migration Plan and tasks' follow-up.
- [Many services touched at once] → mechanical, same two helpers; each module lands with its own
  unit tests, plus one e2e matrix extending `rbac-multi-role-managed-branches.e2e-spec.ts`.

## Migration Plan

No schema change. Deploy, then re-run `pnpm db:seed` (idempotent upserts) or update the two
`RolePermission.condition` values for the Manager role. Rollback: revert the commit; re-seed to
restore the old grants.
