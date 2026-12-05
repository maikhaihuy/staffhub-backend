# Review — schedule-rule-validation (P3)

Both reviewers ran on 2026-12-05 against `feature/schedule-rule-validation` @ `9393958`
(base `origin/develop` @ `e733556`). Fixes below are in the commit after it.

## spec-reviewer — verdict: gaps found (all small)

| # | Severity | Finding | Resolution |
|---|---|---|---|
| S1 | Medium | The brief was rewritten after the proposal (`staffhub-docs` `51cc6cd`): status back to draft, new **Q6** (probation alone at Tân Tạo) not recorded in the change. | Asked Huy: **Q6 = (a)** one red rule for both branches, message ends "(quản lý đứng kèm?)". Implemented in the validator, spec, design (Q6 section), tests. |
| S2 | Medium | The brief's QĐ-39 table (every day 10–12 ≥ 2, CN 08–10 ≥ 2, CN 12–16 ≥ 3; no warning for a missing 3rd person on Sunday 10–12) differs from design D5 (CN 08–16 ≥ 2, CN 10–16 ≥ 3 red). | Asked Huy: **the brief's table**. D5 rewritten; acceptance tests replay the brief's current bullets with that config; NVL golden week no longer expects "CN 06/12 10:00–12:00 có 2/3". |
| S3 | Low | Brief asks Ben to update the DEV seed to the QĐ-39 table; D5 had kept 2–2–2. | `seedDevStaffingConfig` now seeds định mức 1/2/1 and the four coverage rows (upsert by `note`, old Sunday-peak row deleted). Ran `pnpm db:seed` twice on the local DB: 4 rows, no duplicates. Task 3b.1 added. |
| S4 | Low | Brief acceptance bullets asserted with the old 2–2–2 config (Tue Tối headcount, missing "only An" cases, Sunday drop-Em). | Acceptance `describe` rewritten bullet by bullet under the QĐ-39 config (Sunday uses Hà instead of the terminated Em). |
| S5 | Low | No named test for the "staggered staffing" scenario. | Covered by the acceptance tests "Mon Sáng: An whole + Chi 10-12" / "only An" and the Tối pair; spec scenarios renamed to match. |
| S6 | Low | Tân Tạo golden week: not every line says how it differs from the sheet. | Block comment: the sheet only warned "Chiều thiếu 1." on T5 19/11; every other line is a difference, explained where the pattern is new. |
| S7 | Low | `CLAUDE.md` still said staffing values are "stored/validated only; warnings use them later". | Now points to the validation bullet. |
| S8 | Low | Merging several master shifts of one date not described in D1. | Added to D1. |
| S9 | Info | Sort has a 5th tie-breaker (`from`). | Added to D4 and the spec. |

## code-reviewer — verdict: ready (no blockers / majors)

| # | Severity | Finding | Resolution |
|---|---|---|---|
| C1 | Minor | A terminated employee still counted towards `UNDER_HEADCOUNT`/`UNDER_COVERAGE`, so removing them later creates a new warning. | Fixed: terminated employees are left out of headcount and coverage counts (still `TERMINATED`). Spec scenario + unit test "someone past their last day does not count…". |
| C2 | Minor | `ABSENT` assignments / approved leave still count as present; the replacement is not counted. | Not changed — the validator checks the plan. Recorded as a non-goal in design.md; follow-up for Blaise's backlog. |
| C3 | Minor | `CANCELLED` registrations would hide `NOT_REGISTERED` (no API sets it today). | Fixed: include filters `status: { not: CANCELLED }`; service test asserts the filter. |

## Checks after fixes

- `pnpm test`: 54 suites, 584 tests pass.
- `pnpm test:e2e -- schedule-validation`: 5/5 pass; `coverage-requirements`, `branch-schedule-config`,
  `employees`, `time-tracking-row-scoping` pass on their own.
- Full `pnpm test:e2e`: `payroll-crud` fails 2 tests (Manager PATCH bonus → 404) — **same on clean
  `develop`**, unrelated. Other suites (`employees`, `password-auth`, `time-tracking-row-scoping`,
  `manager-availability-visibility`) fail intermittently only when run together on the shared local DB
  and pass alone — pre-existing interference, unrelated to this change.
- `tsc --noEmit -p tsconfig.build.json`: clean. `tsc -p tsconfig.json`: 5 errors, all in untouched spec
  files, identical on `develop`.
- `eslint` on changed files: clean.
