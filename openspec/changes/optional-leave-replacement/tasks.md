## 1. Schema and migration

- [ ] 1.1 `prisma/schema.prisma`: `LeaveRequest.replacementEmployeeId Int?`, `replacementEmployee Employee?`
- [ ] 1.2 `pnpm db:dev --name leave_request_optional_replacement` against the local DB; check the SQL is only `DROP NOT NULL`
- [ ] 1.3 Rollback (documented in design.md): resolve NULL rows by hand, `ALTER COLUMN "replacementEmployeeId" SET NOT NULL`, delete the `_prisma_migrations` row, revert code

## 2. API

- [ ] 2.1 `CreateLeaveRequestDto.replacementEmployeeId` optional; `UpdateLeaveRequestDto.replacementEmployeeId` optional and nullable (`number | null`); Swagger `nullable: true`
- [ ] 2.2 Response/lite DTOs and mapper: `replacementEmployeeId: number | null`, `replacementEmployee` only when set
- [ ] 2.3 `LeaveRequestsService.create`: skip replacement lookup when absent; when present require `approve` on the candidate (`assertCanWrite`, 403) before the existence (404) / differs (400) checks
- [ ] 2.4 `LeaveRequestsService.update`: when `replacementEmployeeId` is sent (value or `null`) require `approve` on the row; `null` clears; value keeps the 404/400 checks; `approveCandidate` accepts `number | null`
- [ ] 2.5 Audit `before`/`after` unchanged in shape (null allowed)

## 3. Tests that must pass

- [ ] 3.1 Unit `leave-requests.service.spec.ts`: create without replacement; Employee create with replacement → 403; approver create with replacement; update set / clear by approver; update by non-approver → 403; reason-only update by non-approver OK; approve without replacement
- [ ] 3.2 E2E `test/leave-request-optional-replacement.e2e-spec.ts`: every scenario in `specs/leave-requests/spec.md` against the real AppModule
- [ ] 3.3 `pnpm test`, `pnpm test:e2e` (all suites), `pnpm lint`, `pnpm build`, `openspec validate --strict optional-leave-replacement` green

## 4. Review

- [ ] 4.1 Run spec-reviewer and code-reviewer; record findings and fixes in `review.md`
- [ ] 4.2 PR body: API changes (nullable `replacementEmployeeId`, approver-only), Migration (+ rollback), Seed: none
