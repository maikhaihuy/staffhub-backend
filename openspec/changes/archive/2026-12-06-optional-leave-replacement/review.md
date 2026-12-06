# Review — optional-leave-replacement

## spec-reviewer — verdict: matches

Every requirement, scenario and task 1.x–3.x is implemented and tested; no design deviation.
LOW findings, all fixed:

- No note-only edit by a non-approver → e2e now also edits `note` alone (200).
- 400/404 for the replacement covered only on POST (unit) / PUT (e2e) → added the update-path unit
  test and the POST-path e2e (Manager filing on behalf).
- Staff-create e2e did not check `replacementEmployee` is absent → asserted.
- Stale "replacement employee lookup" mock in a unit test → removed.

## code-reviewer — verdict: ready

No blocker/major. Verified: no bypass via `PUT /leave-requests/:id/approve` (its DTO has no
replacement field; its missing row scope is pre-existing B4, not worsened) or via the update's DTO
spread (whitelisted; `replacementSent` checks `!== undefined` so value and `null` both need
`approve` before the write); 403 precedes the 404/400 lookups (no id probing); migration matches
the init FK (`ON DELETE RESTRICT`); audit calls unchanged. Minor, both fixed:

- Repo `CLAUDE.md` privileged-fields paragraph listed only `status` for leave requests → now also
  names `replacementEmployeeId` (set or `null`).
- Create DTO accepted `null` without `nullable: true` in Swagger → `nullable: true, type: Number`,
  typed `number | null`.

Pre-existing, not from this change: 4 `tsc --noEmit` errors in untouched spec files; eslint error
at `leave-requests.service.ts` `remove()` audit `before: deleted` (same on `develop`).
