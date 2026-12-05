/**
 * `RolePermission.condition` values shared between `prisma/seed.ts` and the
 * tests that prove what they allow. Plain JSON, no imports, so the seed
 * script (run by ts-node without path aliases) can import it directly.
 */

/**
 * Employee `read:assignments`: own assignments only, draft (Nháp) days
 * included (weekly-schedule-lifecycle, D8). Draft-ness stays visible via
 * `masterShift.publishedAt`; colleagues' rows are never readable.
 */
export const EMPLOYEE_OWN_ASSIGNMENTS_CONDITION = {
  employeeId: '$self',
};
