# Tasks

## 1. Schema and migration

- [x] 1.1 `prisma/schema.prisma`: `SubShiftTemplate.requiredHeadcount Int?`; `SubShift.requiredHeadcount Int?`;
      `BranchScheduleConfig.maxKhungPerDay Int?`; `Employee.terminationDate DateTime? @db.Date`;
      new `CoverageRequirement` model (+ `Branch.coverageRequirements` relation, `@@index([branchId])`,
      `@@map("coverage_requirements")`). Verify: `pnpm db:dev --name add-branch-staffing-requirements`
      creates one additive migration and `pnpm prisma generate` succeeds.
      _2026-11-28: schema done, `prisma validate`/`format` pass, client generates. Migration
      `20261128100000_add_branch_staffing_requirements` was hand-written (no schema engine in the
      sandbox) — still to confirm on a dev DB: `pnpm db:deploy` then `pnpm prisma migrate diff
      --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma
      --shadow-database-url <url>` reports no difference._

## 2. Required headcount on khung

- [x] 2.1 Sub shift template and sub shift DTOs/mappers accept and return `requiredHeadcount`
      (`@IsOptional @IsInt @Min(1)`, `null` allowed on update); service rejects
      `requiredHeadcount > maxAssignments` using merged request + stored values. Verify: unit tests
      in `sub-shift-template.service.spec.ts` and a new/extended `sub-shift` service spec.
- [x] 2.2 `MasterShiftsService.generateFromTemplate()` copies `requiredHeadcount` into each sub
      shift. Verify: extend the existing `generateFromTemplate` unit test.

## 3. Coverage requirements module

- [x] 3.1 `src/modules/coverage-requirements/` (module, service, controller, mapper, types, dto)
      following `src/modules/employees/` conventions; register in `app.module.ts`; `@RequirePermissions`
      on every route; Swagger descriptions say "minimum concurrent headcount".
- [x] 3.2 Validation: weekdays (non-empty, unique, 0–6), `startTime < endTime` by UTC components,
      `minHeadcount ≥ 1`, branch exists (404). Verify: unit tests per rule.
- [x] 3.3 Scoping: list/get via `accessibleWhere(ability, 'read')` with optional `branchId` filter,
      ordered by branch then `startTime`; create checks
      `ability.can('create', subject('coverage-requirements', { branchId }))` → 403; update/delete
      find the row through `accessibleWhere(ability, 'update'|'delete')` → 404. Verify: unit tests
      with a mocked ability.
- [x] 3.4 `prisma/seed.ts`: add `'coverage-requirements'` to `SCHEDULING_SUBJECTS`;
      `permission-condition.helper.ts`: add `'coverage-requirements': ['branchId']`. Verify:
      `pnpm db:seed` runs; `GET /permissions/catalog` lists the subject.
      _2026-11-28: code done; `pnpm db:seed` + catalog check still to run against a DB._
- [x] 3.5 e2e `test/coverage-requirements.e2e-spec.ts`: Manager of branch 1 lists only branch 1,
      gets 403 creating for branch 2 and 404 updating/deleting branch 2's row; Employee can read
      but not write; validation errors return field-level 400s. Verify: `pnpm test:e2e coverage-requirements`.
      _2026-11-28: spec written and type-checks; not run yet (needs a seeded DB)._

## 4. Branch schedule config and employee termination

- [x] 4.1 `BranchScheduleConfig` DTOs/mapper accept and return `maxKhungPerDay` (`@IsOptional @IsInt @Min(1)`).
      Verify: extend `branch-schedule-config.service.spec.ts` and `test/branch-schedule-config.e2e-spec.ts`.
      _2026-11-28: code + unit test done (passing); e2e case added, not run yet (needs a DB)._
- [x] 4.2 Employee create/update DTOs accept `terminationDate` (`YYYY-MM-DD`, `null` clears on
      update), stored via `toWorkDate()`; response includes it; service rejects a date earlier than
      `probationStartDate`/`officialStartDate` (merged values) with
      `FieldValidationException('terminationDate', …)`; the self-profile update DTO does **not**
      accept it. Verify: unit tests in `employee.service.spec.ts` + one case in `test/employees.e2e-spec.ts`.
      _2026-11-28: code + 5 unit tests done (passing); self-profile DTO untouched; e2e case added,
      not run yet (needs a DB)._

## 5. Dev seed and docs

- [x] 5.1 `prisma/seed.ts`: one demo branch config shaped like NVL (template "Ngày" with
      khung Sáng 08:00–12:00 / Trưa 12:00–16:00 / Tối 16:00–21:30, `requiredHeadcount: 2`;
      coverage requirement CN 10:00–16:00 ≥ 3; `maxKhungPerDay: 2`), idempotent. Verify: running
      `pnpm db:seed` twice creates it once.
      _2026-11-28: code done and type-checks; double-seed check still to run against a DB._
- [x] 5.2 Update `CLAUDE.md` domain-model section (`AGENTS.md` no longer exists) (headcount vs ceiling, coverage requirements, termination date). Verify: `pnpm build`, `pnpm lint`,
      `pnpm test` all pass.
      _2026-11-28: done; build tsc clean, lint clean on changed files, 408/408 unit tests._

## Workflow follow-up

- After merge + deploy: re-run the seed (or insert the `coverage-requirements` grants) on the
  deployed database.
- Next: backlog B14 `scope-scheduling-writes-to-managed-branches`, then P1-FE
  `branch-schedule-settings-ui`, then P2.
