# Tasks

## 1. B20 — drop allowCustomAvailabilityTime

- [x] 1.1 Schema: remove the field; `pnpm db:dev --name drop_allow_custom_availability_time` on the
      local DB. Verify: migration SQL is the single `DROP COLUMN`. Rollback: design.md → Migration Plan.
- [x] 1.2 DTOs (create/update/response), mapper, seed (`seedDevStaffingConfig`), unit + e2e tests,
      main spec text. Verify: `grep -r allowCustomAvailabilityTime src prisma/seed.ts test` empty;
      e2e `branch-schedule-config` sends the field → 400.

## 2. B22 — visibility

- [x] 2.1 `seeded-conditions.ts`: `EMPLOYEE_OWN_ASSIGNMENTS_CONDITION = { employeeId: '$self' }`;
      seed + `employee-assignment-visibility.spec.ts` updated. Verify: spec shows own draft
      assignment readable, another employee's not.
- [x] 2.2 Remove `AvailabilityService.present()`. Verify: `availability.service.spec.ts` — an
      `ASSIGNED` row on a draft day is returned `ASSIGNED` to its employee.

## 3. B22 — lock, clear, reset

- [x] 3.1 `ALREADY_ASSIGNED` in `schedule.helper.ts`; `update`/`remove` check (D2). Verify unit tests:
      own row with assignment → 409 on PATCH and DELETE (draft and published), before deadline/closed
      checks; without assignment → ok; Admin deleting another's assigned row → ok.
- [x] 3.2 `UpdateAvailabilityDto` nullable times + resolution (D3). Verify unit tests: null/null
      clears; omitted unchanged; null + value → 400.
- [x] 3.3 `AssignmentsService.remove` resets the linked registration in a transaction (D4). Verify:
      unit test; no reset when `availabilityId` is null.

## 4. E2E

- [x] 4.1 Extend `test/availability-registration-rules.e2e-spec.ts`: employee sees own draft
      assignment via `GET /assignments`; `DELETE`/`PATCH` own assigned registration → 409
      `ALREADY_ASSIGNED`; manager deletes the assignment → registration `REGISTERED` and withdraw
      works; `null`/`null` clears. Update `manager-availability-visibility` / other e2e that assert
      masking. Verify: `pnpm test:e2e` (affected suites green; known `payroll-crud` failure unchanged).

## 5. Docs and review

- [x] 5.1 Repo `CLAUDE.md`: weekly lifecycle bullet (D8 visibility, lock, unassign reset), config
      field removed. Verify: diff reviewed.
- [x] 5.2 `pnpm lint`, `pnpm test`, `tsc`, e2e; `spec-reviewer` + `code-reviewer`; findings and fixes
      in `review.md`.

## Workflow follow-up

- PR body: Summary / API changes (B23) / Migration (`pnpm db:deploy`, rollback SQL) / Seed
  (**re-seed needed**) / Review / How to test.
- After merge: archive on `docs/archive-staff-draft-visibility-and-registration-lock`.
