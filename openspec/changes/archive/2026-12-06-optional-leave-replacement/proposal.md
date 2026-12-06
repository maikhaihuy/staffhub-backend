## Why

Decision D9 (staffhub-docs, 2026-12-05): staff only submit "xin nghỉ" for one of their own
shifts — they do not pick a replacement; the manager/admin approves and finds the replacement.
Today `LeaveRequest.replacementEmployeeId` is a required column and a required field on
`POST /leave-requests`, so a staff leave screen cannot be built without forcing the employee to
choose a colleague. The status half of B36 shipped with harden-employee-permissions (`d684e30`);
this change is the remaining schema half.

## What Changes

- `LeaveRequest.replacementEmployeeId` becomes nullable (`Int?`, migration
  `ALTER COLUMN … DROP NOT NULL`); the `replacementEmployee` relation becomes optional.
- `POST /leave-requests`: `replacementEmployeeId` becomes optional. Setting it requires
  `approve:leave-requests` on that leave request (same rule as setting a non-`PENDING`
  status) — staff filing their own leave cannot name a replacement (403).
- `PUT /leave-requests/:id`: an approver may set the replacement (unchanged) and may clear it
  with `replacementEmployeeId: null`; a non-approver may not change it (403).
- An approver may approve a leave request that has no replacement (the manager re-assigns
  the shift on the week screen; the week validation already warns on under-headcount).
- Responses: `replacementEmployeeId` is `number | null`, `replacementEmployee` is absent/null
  when none is set. **BREAKING** for API clients typed against `number` (frontend: regenerate
  `schema.d.ts`; no screen uses the field yet).

## Capabilities

### New Capabilities
- `leave-requests`: who may file a leave request, who may name or clear its replacement, and
  the optional-replacement contract of the leave request API.

### Modified Capabilities
<!-- none: the privileged-status rule in `authorization` is unchanged -->

## Impact

- `prisma/schema.prisma` + one migration (nullable column, no data change).
- `src/modules/leave-requests/` (DTOs, service, mapper, lite/response DTOs), unit + e2e specs.
- Seed: no change (no permission/subject added) — no re-seed needed.
- Frontend: regenerate API types; the staff leave screen and manager approval UI are later items.
