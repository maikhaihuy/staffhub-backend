import { Prisma } from '@prisma/client';

const employeeName = { select: { id: true, fullName: true } } as const;

/**
 * Nested include for the week planning view. The caller passes its own
 * `accessibleWhere` filters for assignments and availabilities so nested
 * rows stay inside the caller's read scope.
 */
export function weekMasterShiftInclude(
  assignmentWhere: Prisma.AssignmentWhereInput,
  availabilityWhere: Prisma.AvailabilityWhereInput,
) {
  return {
    subShifts: {
      orderBy: { startTime: 'asc' },
      include: {
        assignments: {
          where: assignmentWhere,
          include: { employee: employeeName },
        },
        availabilities: {
          where: availabilityWhere,
          include: { employee: employeeName },
        },
      },
    },
  } satisfies Prisma.MasterShiftInclude;
}

export type WeekMasterShift = Prisma.MasterShiftGetPayload<{
  include: ReturnType<typeof weekMasterShiftInclude>;
}>;
