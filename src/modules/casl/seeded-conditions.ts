/**
 * `RolePermission.condition` values shared between `prisma/seed.ts` and the
 * tests that prove what they allow. Plain JSON, no imports, so the seed
 * script (run by ts-node without path aliases) can import it directly.
 */

/**
 * Employee `read:assignments`: own assignments of **published** days only
 * (weekly-schedule-lifecycle). A draft day's roster — the caller's own row
 * included — stays hidden until the manager publishes the week.
 */
export const EMPLOYEE_PUBLISHED_ASSIGNMENTS_CONDITION = {
  employeeId: '$self',
  subShift: {
    is: { masterShift: { is: { publishedAt: { not: null } } } },
  },
};
