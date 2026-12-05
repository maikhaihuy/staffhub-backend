import { AvailabilityStatus, Prisma } from '@prisma/client';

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

const employeeFacts = {
  select: {
    id: true,
    fullName: true,
    probationStartDate: true,
    officialStartDate: true,
    terminationDate: true,
  },
} as const;

/**
 * Nested include for week validation: the week view's shape plus the
 * employee dates the rules need, under the caller's read scope.
 */
export function weekValidationInclude(
  assignmentWhere: Prisma.AssignmentWhereInput,
  availabilityWhere: Prisma.AvailabilityWhereInput,
) {
  return {
    subShifts: {
      orderBy: { startTime: 'asc' },
      include: {
        assignments: {
          where: assignmentWhere,
          select: {
            plannedStartTime: true,
            plannedEndTime: true,
            employee: employeeFacts,
          },
        },
        availabilities: {
          // A cancelled registration is no registration.
          where: {
            AND: [
              availabilityWhere,
              { status: { not: AvailabilityStatus.CANCELLED } },
            ],
          },
          select: { employeeId: true, startTime: true, endTime: true },
        },
      },
    },
  } satisfies Prisma.MasterShiftInclude;
}

export type ValidationMasterShift = Prisma.MasterShiftGetPayload<{
  include: ReturnType<typeof weekValidationInclude>;
}>;
