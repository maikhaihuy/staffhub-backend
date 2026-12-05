import { Prisma } from '@prisma/client';

export const assignmentInclude = {
  employee: { select: { id: true, fullName: true, phoneNumber: true } },
  availability: true,
  subShift: {
    include: {
      masterShift: {
        // publishedAt: null = draft (Nháp) day; staff see their own draft
        // assignments and the frontend labels them from this (D8).
        select: {
          id: true,
          branchId: true,
          title: true,
          workDate: true,
          publishedAt: true,
        },
      },
    },
  },
} satisfies Prisma.AssignmentInclude;

export type AssignmentWithRelations = Prisma.AssignmentGetPayload<{
  include: typeof assignmentInclude;
}>;
