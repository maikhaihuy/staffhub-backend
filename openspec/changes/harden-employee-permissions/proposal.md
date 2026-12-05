## Why

A backend review (staffhub-docs `backlog.md` B30, B31, B32, plus the status part of B36) found four places where the seeded
`Employee` role can do more than self-service: read every colleague's personal data, create paid
hours or manager-only attendance records, file an already-approved leave, and complete tasks in
someone else's name. B30 and B31
must be closed before the parallel run (payroll parity with the sheet); B32 before the B29
"Nhiệm vụ" tab ships.

## What Changes

- **B30 — Employee reads only their own employee record.** The seeded `Employee` grant of
  `read:employees` gets the condition `{ "userId": "$self" }`. `GET /employees` returns only the
  caller's own row; `GET /employees/:id` for anyone else → 404. Manager/Admin unchanged.
  `employees` is added to the `$self`-scopable subjects (`userId`) so the permission catalog
  documents it.
- **B31 — No staff-created paid hours or manager attendance records.**
  - The seeded `Employee` role loses `create` on `time-logs` and `attendance-history` (decision
    D3: no employee check-in/out for now; the Manager corrects actual hours). `read` stays
    self-scoped. **BREAKING** for any client posting these as an Employee (none in the frontend).
  - Defence in depth, for any role (incl. custom roles granted `create` via the API):
    `POST /time-tracking` with a `status` other than `PENDING` or a `multiplier` other than `1`
    requires `verify:time-logs` → otherwise 403; the time log's `employeeId` must be the
    assignment's employee → otherwise 400.
  - `POST /attendance-history` with `action: MANAGER_ADJUST` requires `update` on the referenced
    assignment (Manager of its branch, Admin) → otherwise 403.
- **B32 — Tasks completed only as self.** `POST /tasks/:id/complete` with a
  `completedByEmployeeId` other than the caller's own employee requires `update` on that task
  (Manager of its branch, Admin) → otherwise 403. Omitting it still means "the caller".
- **B36 (status part) — staff leave requests are filed `PENDING`.** `POST /leave-requests` with a
  `status` other than `PENDING` requires `approve:leave-requests` → otherwise 403 (staffhub-docs
  D9: the manager/admin approves). Making `replacementEmployeeId` optional (the rest of B36, a
  migration) is a separate change.
- Re-seed needed (Employee role grants change).

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `authorization`: the seeded `Employee` permission set changes (employees read self-scoped, no
  `create` on time-logs / attendance-history), and a new requirement that self-service writes
  cannot set privileged fields (time-log status/multiplier, leave status, `MANAGER_ADJUST`,
  completing a task as someone else) without the matching privileged permission.

## Impact

- Code: `prisma/seed.ts`, `src/common/guards/permission-condition.helper.ts`
  (`SELF_SCOPABLE_SUBJECT_FIELDS`), `src/modules/time-tracking/time-tracking.service.ts`,
  `src/modules/attendance-history/attendance-history.service.ts`,
  `src/modules/leave-requests/leave-requests.service.ts`,
  `src/modules/tasks/task.service.ts` (+ controller to pass the ability), their unit specs, e2e.
- API: responses unchanged in shape; new 403/400 cases listed above. No migration.
- Deploy: re-seed staging/production after merge (Employee role grants are rewritten by the seed).
- Frontend: staff screens only call `GET /employees/:id` with their own id and never create time
  logs / attendance history — no change needed. Pippo's condition editor
  (`features/permissions/utils/condition.ts`) may want `employees → userId` for `$self`.
