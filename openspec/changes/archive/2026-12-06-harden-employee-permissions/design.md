## Context

See proposal.md — Why. Current state (develop @ 8a80e0c):

- Seed: `Employee` holds unconditioned `read:employees`, and `create` on `time-logs` /
  `attendance-history` (self-scoped). `PermissionsGuard` only checks action/subject type; the
  services check the self condition on the *employee*, not on the privileged fields.
- `TimeTrackingService.create` copies `status`, `multiplier`, times straight from the DTO and
  never checks that `employeeId` owns `assignmentId`. Payroll generation pays every `VERIFIED`
  time log at its `multiplier`.
- `AttendanceHistoryService.create` accepts any `AttendanceAction`, incl. `MANAGER_ADJUST`.
- `LeaveRequestsService.create` stores `createDto.status || PENDING` — an Employee can file an
  `APPROVED` leave.
- `TasksService.complete` uses `dto.completedByEmployeeId ?? caller's employee` and only checks
  that that employee is assigned to the task's shift. It receives no `Ability`.
- `$self` resolves only under `employeeId`/`*EmployeeId` and `userId`/`*UserId` keys.
- Staffhub-docs decision **D3**: no employee check-in/out for now; the Manager corrects actual
  hours.

## Goals / Non-Goals

**Goals:** close B30/B31/B32 and the status part of B36 in the seed *and* in the services, so a custom role created through
`/role-permissions` cannot reopen the hole.

**Non-Goals:**
- Branch-scoping the Manager's `time-logs` / `attendance-history` / `leave-requests` grants (P4).
- `POST /assignments/:id/check-in|check-out` — kept as is (writes CHECK_IN/CHECK_OUT history
  internally, no pay effect; D3 is enforced in the frontend).
- Restricting task completion to today / published days, or an undo endpoint (B32 "optional").
- Cleaning up time logs / attendance rows Employees may already have created on staging.

## Decisions

**D1 — B30 scope via `{ "userId": "$self" }`, no new token.** `Employee.userId` is the same link
`JwtAccessStrategy` uses to derive the caller's `employeeId`, so "own employee record" ⇔
`Employee.userId = caller.userId`. The existing resolver already maps a `userId` key to the
caller's user id; `findAll`/`findOne` already apply `accessibleWhere`, so other rows 404.
`employees: ['userId']` is added to `SELF_SCOPABLE_SUBJECT_FIELDS` so `GET /permissions/catalog`
documents it. *Rejected:* `{ id: "$self" }` / a new `$selfEmployee` token (backlog wording) —
needs resolver + catalog changes for the same result.

**D2 — B31: remove the grants, and guard the fields.** The Employee role drops `create` on
`time-logs` and `attendance-history` (D3 means no staff UI creates them; the frontend only
reads). Independently of role, the services enforce:
- time log: `status ∉ {undefined, PENDING}` or `multiplier ≠ 1` → requires
  `ability.can('verify', 'time-logs')`, else `ForbiddenException`. Reject rather than silently
  coerce so a client bug is visible. `employeeId` (after the existing self fallback) must equal
  `assignment.employeeId`, else `BadRequestException`.
- attendance history: `MANAGER_ADJUST` → requires `ability.can('update',
  subject('assignments', <assignment with subShift.masterShift.branchId>))` (`assertCanWrite`),
  i.e. Manager of that branch or Admin. "Adjust" is an edit of the assignment, so `update` on
  it is the natural gate. *Rejected:* a new `adjust` action — another permission row and seed
  change for no extra expressiveness.

**D3 — B32: acting for someone else needs `update` on the task.** The controller passes the
`Ability` and the caller's `employeeId` to `complete`. If `completedByEmployeeId` is given and
differs from the caller's employee, require `assertCanWrite(ability, 'update', 'tasks',
<task with masterShift/subShift branch shape>)` — the seeded Manager `update:tasks` grant is
branch-scoped (`TASK_MANAGED_BRANCH_CONDITION`), Admin is unconditioned, Employee has none.
*As built:* the check is a type-level `ability.can('update', 'tasks')` (so `accessibleBy` never
throws for a role without the rule) followed by `task.findFirst({ where: inScope(id, ability,
'update', 'tasks') })` → none = 403. Same result as `assertCanWrite` with a hand-built candidate,
but the database evaluates the condition, so it can't drift from `TASK_MANAGED_BRANCH_CONDITION`'s
relation shape; costs one indexed query, only on the on-behalf path.
*Rejected:* silently ignoring the field for non-managers (backlog option) — a 403 makes the
misuse visible and keeps the Manager's on-behalf flow explicit.

**D5 — B36 status part: same field guard for leave requests.** `POST /leave-requests` with a
`status` other than `PENDING` requires `ability.can('approve', 'leave-requests')` (type-level,
like D2), else 403. Staffhub-docs D9: staff only submit "xin nghỉ"; the manager/admin approves.
`replacementEmployeeId` becoming optional (schema change) is the separate B36 change.

**D6 — privileged fields are checked on the concrete row, on create *and* update** (from
code review). `verify` (time logs) and `approve` (leave requests) are checked with
`assertCanWrite` against a candidate carrying the row's own fields plus
`assignment.subShift.masterShift.branchId`, so a conditional grant (e.g. P4's branch-scoped
Manager `verify`/`approve`, or a custom self-scoped one) covers only matching rows. The generic
`PUT /time-tracking/:id` (changing `status`/`multiplier`) and `PUT /leave-requests/:id` (setting a
non-`PENDING` `status`) apply the same check — otherwise `update` alone would verify/approve one
call after create. Both routes now receive the `Ability`; `PUT /time-tracking/:id` also stops
using its placeholder `currentUserId = 1` and records the real caller (it was the same line).
*Rejected:* removing `status`/`multiplier` from the update DTOs — an API change for the frontend
with the same protection.

**D7 — leave absence must own the assignment** (approved by Huy after code review): mirrors the
time-log rule in D2 — `absenceEmployeeId` (after the self fallback) ≠ `assignment.employeeId` →
400. Otherwise a staff member could file leave against a colleague's shift.

**D4 — no migration; re-seed.** Role grants are data written by `prisma/seed.ts` (the `Employee`
role's `rolePermissions` are `deleteMany`+recreated on upsert). Deploy = re-run the seed.

## Risks / Trade-offs

- [A role edited by hand on staging/production gets overwritten by the re-seed] → same as every
  previous seed change; noted in the PR body.
- [Existing Employee-created VERIFIED time logs on staging would still be paid] → none expected
  (no staff UI creates them); Dom/Huy can check with a query before the parallel run.
- [Manager-only on-behalf completion now needs a managed branch] → intended; Admin unaffected.

## Migration Plan

No schema migration. After merge: re-seed staging (`pnpm db:seed`), then production with the
release. Rollback: revert the PR and re-seed (restores the previous Employee grants).
