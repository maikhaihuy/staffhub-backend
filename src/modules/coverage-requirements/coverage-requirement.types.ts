import { Prisma } from '@prisma/client';

export const coverageRequirementInclude =
  {} satisfies Prisma.CoverageRequirementInclude;

export type CoverageRequirementWithRelations =
  Prisma.CoverageRequirementGetPayload<{
    include: typeof coverageRequirementInclude;
  }>;
