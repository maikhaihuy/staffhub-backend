# Review — availability-deadline-and-planned-window (P2b)

Reviewed 2026-12-04 on `feature/availability-deadline-and-planned-window` @ `c1e15bb`; fixes in the
following commit.

## spec-reviewer — verdict: matches (low gaps only)

| # | Severity | Finding | Fix |
|---|---|---|---|
| S1 | low | "Manager still assigns after the deadline" had no test | e2e: Admin `POST /assignments` on a past-deadline khung → 201 |
| S2 | low | `PATCH /availability` with `status` → 400 not tested | e2e case added |
| S3 | low | A lone `plannedStartTime: null` on `PATCH` cleared the window instead of 400 (spec: one bound without the other → 400) | `windowFromBody` rejects when exactly one key is present; unit test |

## code-reviewer — verdict: fix first (1 major, 4 minor)

| # | Severity | Finding | Fix |
|---|---|---|---|
| C1 | major | The stored planned window was re-validated on every `PATCH /assignments/:id`. After a manager narrows a staffed khung (`PATCH /sub-shifts/:id`), unrelated edits (note, status) failed with 400. On create, a copied availability window that no longer fits the khung caused a 400 the manager never asked for. | Validate only a body-supplied pair. The stored pair is kept as is. A copied window that no longer fits falls back to the whole khung. Unit tests for both. Spec + design D6 updated. |
| C2 | minor | Lone-null bound (same as S3) | see S3 |
| C3 | minor | `@IsDateString()` accepts `+07:00` or no offset, which stores a shifted instant and breaks the floating convention | `@Matches(/Z$/)` on both planned fields; Swagger text explains the convention; e2e `+07:00` → 400. Spec + design D5 updated. Availability's own `startTime/endTime` have the same latent issue (pre-existing, untouched; noted for backlog). |
| C4 | minor | The e2e "copies the registered window" test depended on an earlier test's row | The test upserts its own availability |
| C5 | minor | e2e fixtures add `EmployeeBranch` rows to the shared dev employee and relied on cascade-only cleanup | Explicit `employeeBranch.deleteMany` in both specs' `afterAll` |

Confirmed fine by code-reviewer: no new routes/permissions; self-only create/update and
`ability.can('delete')` on remove unchanged; D1 deadline exemption; audit rows unchanged (full row
includes the window); migration additive; floating-time helpers use UTC getters only; the
`manager-availability-visibility` fixture changes don't weaken its manager-scoping assertions.

## Evidence after fixes

- `pnpm test`: 52 suites, 539 tests passed.
- `tsc --noEmit -p tsconfig.build.json`: 0 errors. Full `tsc --noEmit` (incl. specs): 5 errors, all
  in spec files already failing on `develop` (assignment `$transaction` mock, auth, role-permissions,
  tasks).
- eslint: no new errors. The 5 remaining errors are in files this change doesn't touch (auth.controller,
  leave-requests, permission, time-tracking), same as on `develop`.
- `pnpm test:e2e --runInBand` (local DB, re-seeded): 158/160. The 2 failures are in
  `payroll-crud.e2e-spec.ts` (admin login → 401 at `GET /roles`) and fail identically on clean
  `develop`. Without `--runInBand`, parallel suites trip the `/auth/login` throttle and more suites
  fail at random. Pre-existing as well.
