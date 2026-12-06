## 1. Schema and migration

- [x] 1.1 `prisma/schema.prisma`: `LeaveRequest.replacementEmployeeId Int?`, `replacementEmployee Employee?`
- [x] 1.2 Migration `20261206120000_leave_request_optional_replacement` (only `DROP NOT NULL`; relation pinned `onDelete: Restrict` so making it optional does not switch the FK to `SET NULL`). Hand-written + `migrate deploy` locally: `migrate dev` refuses because the already-applied `20261205103433_drop_allow_custom_availability_time` was edited after it was applied (pre-existing local checksum drift); `migrate diff` DB→schema is empty after deploy
- [x] 1.3 Rollback (documented in design.md): resolve NULL rows by hand, `ALTER COLUMN "replacementEmployeeId" SET NOT NULL`, delete the `_prisma_migrations` row, revert code

## 2. API

- [x] 2.1 `CreateLeaveRequestDto.replacementEmployeeId` optional; `UpdateLeaveRequestDto.replacementEmployeeId` optional and nullable (`number | null`); Swagger `nullable: true`
- [x] 2.2 Response/lite DTOs and mapper: `replacementEmployeeId: number | null`, `replacementEmployee` only when set
- [x] 2.3 `LeaveRequestsService.create`: skip replacement lookup when absent; when present require `approve` on the candidate (`assertCanWrite`, 403) before the existence (404) / differs (400) checks
- [x] 2.4 `LeaveRequestsService.update`: when `replacementEmployeeId` is sent (value or `null`) require `approve` on the row; `null` clears; value keeps the 404/400 checks; `approveCandidate` accepts `number | null`
- [x] 2.5 Audit `before`/`after` unchanged in shape (null allowed)

## 3. Tests that must pass

- [x] 3.1 Unit `leave-requests.service.spec.ts`: create without replacement; Employee create with replacement → 403; approver create with replacement; update set / clear by approver; update by non-approver → 403; reason-only update by non-approver OK; approve without replacement
- [x] 3.2 E2E `test/leave-request-optional-replacement.e2e-spec.ts`: every scenario in `specs/leave-requests/spec.md` against the real AppModule
- [x] 3.3 `pnpm test`, `pnpm test:e2e` (all suites), `pnpm lint`, `pnpm build`, `openspec validate --strict optional-leave-replacement` green

## 4. Review

- [x] 4.1 Run spec-reviewer and code-reviewer; record findings and fixes in `review.md`
- [x] 4.2 PR body: API changes (nullable `replacementEmployeeId`, approver-only), Migration (+ rollback), Seed: none
