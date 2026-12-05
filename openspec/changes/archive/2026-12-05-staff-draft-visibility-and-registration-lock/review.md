# Review — staff-draft-visibility-and-registration-lock

## spec-reviewer — matches

| # | Finding | Resolution |
|---|---------|------------|
| S1 | Task 1.2 "main spec text": `openspec/specs/branch-schedule-configs-crud/spec.md` still lists `allowCustomAvailabilityTime` | By design: the MODIFIED delta replaces it at archive. Not edited by hand to avoid conflicting with the archive merge. |
| S2 | `GET /assignments/:id` → 404 for a colleague's row covered only indirectly (list `[]`, instance check denied) | Accepted. `findOne` uses the same `accessibleWhere` filter as the list. |
| S3 | Audit row for the assignment delete written after the transaction (convention) | Fixed (C1). |
| S4 | Controller `create`/`update` no longer take `@CaslAbility()` | Expected: it was only used by the removed `present()` (D1). |

## code-reviewer — fix first → fixed

| # | Sev | Finding | Resolution |
|---|-----|---------|------------|
| C1 | major | `AssignmentsService.remove` audits outside its new `$transaction` | `record(…, tx)` inside the transaction, for `create` too. |
| C2 | major | Registration status flip (`REGISTERED`↔`ASSIGNED`) not audited on `availability` | `setRegistrationStatus()` audits `update` with before/after inside the transaction, on create and remove. Unit tests assert both audit rows with the tx client. Design D4 and spec updated. |
| C3 | minor | Check-then-write race (manager assigns while employee edits) | Accepted residual risk, recorded in D2. The window is milliseconds; the manager sees the result and the P3 validation flags a mismatch. |
| C4 | minor | Moving an assignment to another khung keeps the link but drops the lock; withdrawing would null the link | Lock now also applies while any assignment is linked to the registration (`findFirst` OR `availabilityId`). D2, spec and CLAUDE.md updated. |
| C5 | minor | No test for the mixed-null 400 | Already covered: `it.each` "null + value" / "value + omitted" / "null + omitted" in `availability.service.spec.ts`, plus an e2e 400. |
| C6 | minor | Condition only reaches an existing DB after a re-seed | In the PR body: **re-seed needed** on deploy. |

## Checks

- `pnpm test`: all green (unit).
- `tsc`: 5 errors, all in untouched spec files, identical on `develop`.
- eslint on changed files: 0 errors (2 pre-existing `no-unsafe-argument` warnings in spec files).
- `pnpm test:e2e --runInBand`: 17/18 suites; the only failure is `payroll-crud` (2 tests, Manager PATCH bonus → 404), pre-existing on `develop`.
