## 1. Seed and condition catalog (B30, B31)

- [x] 1.1 `prisma/seed.ts`: Employee `read:employees` gets `{ userId: '$self' }` (exported from `src/modules/casl/seeded-conditions.ts` as `EMPLOYEE_OWN_RECORD_CONDITION`); remove Employee `create` on `time-logs` and `attendance-history` (keep self-scoped `read`); update the comments
- [x] 1.2 `permission-condition.helper.ts`: add `employees: ['userId']` to `SELF_SCOPABLE_SUBJECT_FIELDS`

## 2. Time logs (B31)

- [x] 2.1 `TimeTrackingService.create`: non-`PENDING` status or `multiplier ≠ 1` without `verify:time-logs` → 403; `employeeId ≠ assignment.employeeId` → 400
- [x] 2.2 Unit tests in `time-tracking.service.spec.ts` for both rules (allowed for a verifier, rejected otherwise, mismatch → 400)

## 3. Attendance history (B31)

- [x] 3.1 `AttendanceHistoryService.create`: `MANAGER_ADJUST` requires `update:assignments` on the referenced assignment (`assertCanWrite`, candidate carries the branch shape of the Manager condition) → 403
- [x] 3.2 Unit tests in `attendance-history.service.spec.ts`

## 4. Task completion (B32)

- [x] 4.1 `TaskController.complete` passes `ability` and caller `employeeId`; `TasksService.complete` requires `update:tasks` on the task when `completedByEmployeeId` ≠ caller's employee → 403
- [x] 4.2 Unit tests in `task.service.spec.ts` (self ok, omitted ok, other employee → 403, Manager of branch ok)

## 4b. Leave requests (B36 status part, added after D9)

- [x] 4b.1 `LeaveRequestsService.create`: non-`PENDING` status without `approve:leave-requests` → 403
- [x] 4b.2 Unit tests in `leave-requests.service.spec.ts`; e2e cases in `test/harden-employee-permissions.e2e-spec.ts`

## 4c. Code-review fixes

- [x] 4c.1 `verify`/`approve` checked on the concrete row (`assertCanWrite`) on create
- [x] 4c.2 Same check on `PUT /time-tracking/:id` (status/multiplier) and `PUT /leave-requests/:id` (status); controllers pass the `Ability` and the real caller id
- [x] 4c.4 Leave create: `absenceEmployeeId` must own the assignment → 400 (approved by Huy); unit + e2e
- [x] 4c.3 Unit tests (branch-scoped verifier/approver, update paths) and e2e for the other-branch Manager (MANAGER_ADJUST, on-behalf completion)

## 5. E2E and docs

- [x] 5.1 New `test/harden-employee-permissions.e2e-spec.ts` with the seeded Employee/Manager roles: Employee `GET /employees` = only self, `GET /employees/:otherId` → 404; Employee `POST /time-tracking` and `POST /attendance-history` → 403; Employee complete-as-colleague → 403, as self → 201; Manager completes on behalf → 201; Manager VERIFIED time log ok; mismatched assignment/employee → 400
- [x] 5.2 Fix any existing spec that relied on the old Employee grants (`casl-ability.factory.spec.ts`, `permissions.guard.spec.ts`, `time-tracking-row-scoping.e2e-spec.ts`)
- [x] 5.3 Update `CLAUDE.md` (Authorization section: Employee employees-read scope and privileged-field rule)

## 6. Verification (must pass before PR)

- [x] 6.1 `pnpm test` green
- [x] 6.2 `pnpm test:e2e` for the new spec and the touched e2e specs green against the local DB (re-seeded); report pre-existing failures (e.g. `payroll-crud`, B26) separately
- [x] 6.3 `pnpm exec tsc --noEmit`, `pnpm lint`, `openspec validate harden-employee-permissions --strict`
- [x] 6.4 spec-reviewer + code-reviewer → `review.md`

Rollback: no migration — revert the PR and re-run `pnpm db:seed`.
