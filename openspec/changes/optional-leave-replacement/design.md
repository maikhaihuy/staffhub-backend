## Context

See proposal.md — Why. `LeaveRequestsService.create`/`update` already gate a non-`PENDING`
status behind `approve:leave-requests` checked on the concrete row (`assertCanWrite` with
`approveCandidate`, which already carries `replacementEmployeeId` and the assignment's branch).
Updates are only allowed while the request is `PENDING`. Employee's `read:leave-requests`
grant is `$self`-scoped; `findAll` for an employee also matches rows where they are the
replacement (`OR … replacementEmployeeId`), which simply never matches a `NULL`.

## Goals / Non-Goals

**Goals:** nullable replacement end-to-end (DB, DTOs, responses); naming/clearing a replacement
is an approver-only action.

**Non-Goals:** the staff leave screen and manager approval UI (frontend, later); automatically
re-assigning the shift to the replacement on approval (today nothing does that either — the
manager re-assigns on the week screen per D9); B4 (Manager leave grants not branch-scoped)
— unchanged here.

## Decisions

1. **Setting a replacement requires `approve:leave-requests`, on create and update.**
   D9 says staff do not pick a replacement. Alternatives: silently ignore the field from
   non-approvers (hides client bugs, inconsistent with the status rule which 403s), or accept it
   as a staff "suggestion" (contradicts D9). Reuses the existing `approveCandidate` check and
   `APPROVE_REQUIRED`-style 403, so a branch-scoped approver only covers its branches.
   Consequence: a Manager/Admin filing on an employee's behalf with a replacement still works
   (they hold `approve`).
2. **`replacementEmployeeId: null` on `PUT` clears it** (approver only); omitted = unchanged.
   DTO: `@IsOptional() @IsInt()` with `ValidateIf(v !== null)` semantics — `null` passes
   validation. Existing checks stay: the replacement must exist (404) and differ from the
   absent employee (400).
3. **Approval without a replacement is allowed.** The shift is re-staffed through assignments;
   `validateWeek` already reports `UNDER_HEADCOUNT`.
4. **Migration is a plain `DROP NOT NULL`** — no backfill, no data change, safe online.

## Risks / Trade-offs

- [API clients assuming `replacementEmployeeId: number`] → listed under API changes in the PR;
  only generated types reference it in the frontend.
- [Rollback with NULL rows] → `SET NOT NULL` fails once any row is NULL; rollback must first
  delete or backfill those rows (see Migration Plan).

## Migration Plan

- Forward: `pnpm db:dev --name leave_request_optional_replacement` →
  `ALTER TABLE "leave_requests" ALTER COLUMN "replacementEmployeeId" DROP NOT NULL;`
  Deploy via the normal `db:deploy` (Dom); no re-seed.
- Rollback: revert the code, then
  `UPDATE "leave_requests" SET "replacementEmployeeId" = "absenceEmployeeId" …` is **not**
  valid (violates absent ≠ replacement), so NULL rows must be resolved by hand (set a real
  replacement or delete the request) before
  `ALTER TABLE "leave_requests" ALTER COLUMN "replacementEmployeeId" SET NOT NULL;`
  and removing the migration row from `_prisma_migrations`.

## Implementation notes

- Making the relation optional would flip Prisma's default `onDelete` from `Restrict` to
  `SetNull`; the relation is pinned to `onDelete: Restrict` so deleting an employee who is a
  replacement stays blocked, as today. The migration is therefore only `DROP NOT NULL`.
- Existing tests that had staff (or a create-only Manager ability) send a replacement were
  updated: under D9 that is now a 403.
