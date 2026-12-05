# Review — harden-employee-permissions

## Subagent reviews (2026-12-05/06)

First run stopped on an API rate limit; re-run after the reset on the full diff (incl. B36 status).

### spec-reviewer — verdict: matches (minor gaps only)

| Finding | Severity | Fix |
|---|---|---|
| No test for "complete with an explicit own id" | low | Unit test added (`task.service.spec.ts`). |
| D3 says `assertCanWrite`, code uses type-level `can` + scoped `findFirst` | low | Recorded "as built" in design.md D3 (DB evaluates the condition, can't drift). |
| No e2e for Manager filing an APPROVED leave | low | Covered by unit tests (type- and branch-scoped approver); left. |

### code-reviewer — verdict: fix first

| Finding | Severity | Fix |
|---|---|---|
| `verify`/`approve` guards were type-level → a conditional grant passed for any row | major | Instance-level `assertCanWrite` with the row + assignment branch shape (design D6). Unit tests: other-branch verifier/approver → 403, same-branch approver → OK. |
| `PUT /time-tracking/:id` / `PUT /leave-requests/:id` wrote `status`/`multiplier` with only `update` | major | Same check on update (changing status/multiplier; non-PENDING leave status); controllers pass the `Ability`. `PUT /time-tracking/:id` now records the real caller instead of placeholder `1`. Unit tests added. |
| Leave create doesn't check `absenceEmployeeId` owns the assignment | minor | Approved by Huy → 400 on mismatch (design D7); unit + e2e. |
| design D3 text vs code | minor | Fixed (above). |
| No e2e for other-branch Manager denials | minor | e2e added: other-branch Manager MANAGER_ADJUST → 403, on-behalf completion → 403. |

Found while fixing: two new unit tests first used conditions the resolver rejects (`{ not: "$self" }`), so one passed for the wrong reason (rule dropped). Replaced with real branch-scoped conditions.

## Self-review (Ben, against the code-reviewer checklist)

| # | Check | Result |
|---|---|---|
| 1 | Every touched route keeps `@RequirePermissions` | Yes — no route added; `complete` now also receives `@CaslAbility()`. |
| 2 | Fail-closed paths | Time log: type-level `can('verify')` before honouring status/multiplier. Task: type-level `can('update')` before the scoped `findFirst` (`accessibleBy` throws without a rule — caught in unit test, fixed). MANAGER_ADJUST: instance-level `assertCanWrite` with the Manager condition's relation shape. |
| 3 | Self fallback + mismatch | Self-scoped time-log caller's spoofed `employeeId` still falls back to own; the new assignment-owner check runs after it → spoofing someone else's assignment = 400. |
| 4 | Caller identity consistency (B32) | `user.employeeId` (JWT) and `getEmployeeIdForUser` both read `user.employee.id` fresh per request, so "omitted field" never needs `update`. |
| 5 | Audit convention | Unchanged: time-log and attendance-history creates still audited after the write; rejected writes audit nothing (unit-tested). `tasks` is not an audited subject. |
| 6 | Seed idempotency | Employee `rolePermissions` are `deleteMany`+recreated on upsert; re-seed applied cleanly to the local DB. |
| 6b | B36 status (added after D9) | Non-`PENDING` leave status needs type-level `can('approve')`; rejected create audits nothing (unit-tested). |
| 7 | Data leaks elsewhere (B30) | Employee reads assignments/leave-requests/time-logs only self-scoped, so no other route returns colleagues' employee rows. |

Notes:
- After B30, staff screens that need colleagues (B24 team schedule, shift swap) use B35, never
  `GET /employees`. Leave requests don't need it (D9).

## Test evidence (after review fixes)

- `pnpm test`: 54 suites, 625 tests passed.
- `pnpm test:e2e -- harden-employee-permissions time-tracking-row-scoping`: 21/21 passed (local DB, re-seeded).
- Full `pnpm test:e2e --runInBand`: only `payroll-crud` (2 tests, **B26**) fails consistently — same as on
  `develop`. Earlier runs also showed one order-dependent failure in a different suite each time
  (`schedule-validation` / `rbac-multi-role`); each passes alone; the final full run (20 suites, 184 tests) had only the 2 B26 failures.
- `tsc --noEmit`: 4 errors, all pre-existing `$transaction`/DTO mock typing in specs (develop: 5).
- `eslint`: 5 errors, all pre-existing `no-unsafe-assignment` on untouched lines.
- `openspec validate harden-employee-permissions --strict`: valid.
