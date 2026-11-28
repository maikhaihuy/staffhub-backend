/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CoverageRequirementsService } from './coverage-requirement.service';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CaslAbilityFactory } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { LoggerService } from '@common/logger/logger.service';

const SUBJECT = 'coverage-requirements';
const factory = new CaslAbilityFactory({
  warn: jest.fn(),
} as unknown as LoggerService);
const adminAbility = factory.createForUser({
  permissions: [{ action: 'manage', subject: 'all' }],
});
const managerOfBranch1 = factory.createForUser({
  permissions: ['create', 'read', 'update', 'delete'].map((action) => ({
    action,
    subject: SUBJECT,
    condition: { branchId: { in: '$managedBranches' } },
  })),
  managedBranches: [1],
});

describe('CoverageRequirementsService', () => {
  let prisma: {
    coverageRequirement: {
      create: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    branch: { findUnique: jest.Mock };
  };
  let service: CoverageRequirementsService;

  const row = {
    id: 7,
    branchId: 1,
    daysOfWeek: [0],
    startTime: new Date('1970-01-01T10:00:00.000Z'),
    endTime: new Date('1970-01-01T16:00:00.000Z'),
    minHeadcount: 3,
    note: null,
    createdAt: new Date(),
    createdBy: 1,
    updatedAt: new Date(),
    updatedBy: 1,
  };
  const dto = {
    branchId: 1,
    daysOfWeek: [0],
    startTime: '1970-01-01T10:00:00.000Z',
    endTime: '1970-01-01T16:00:00.000Z',
    minHeadcount: 3,
  };

  beforeEach(() => {
    prisma = {
      coverageRequirement: {
        create: jest.fn().mockResolvedValue(row),
        findMany: jest.fn().mockResolvedValue([row]),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue(row),
        delete: jest.fn(),
      },
      branch: { findUnique: jest.fn().mockResolvedValue({ id: 1 }) },
    };
    service = new CoverageRequirementsService(
      prisma as unknown as PrismaService,
    );
  });

  describe('create', () => {
    it('creates the Sunday peak requirement with sorted, deduplicated weekdays', async () => {
      const result = await service.create(
        { ...dto, daysOfWeek: [6, 0, 6] },
        managerOfBranch1,
        1,
      );
      expect(prisma.coverageRequirement.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            branchId: 1,
            daysOfWeek: [0, 6],
            startTime: new Date('1970-01-01T10:00:00.000Z'),
            endTime: new Date('1970-01-01T16:00:00.000Z'),
            minHeadcount: 3,
          }),
        }),
      );
      expect(result.minHeadcount).toBe(3);
    });

    it('rejects a window whose end is not after its start (field error on endTime)', async () => {
      await expect(
        service.create(
          { ...dto, endTime: '1970-01-01T10:00:00.000Z' },
          adminAbility,
          1,
        ),
      ).rejects.toMatchObject({
        response: { errors: { endTime: expect.any(Array) } },
      });
      expect(prisma.coverageRequirement.create).not.toHaveBeenCalled();
    });

    it('rejects an unparsable time (field error on startTime)', async () => {
      await expect(
        service.create({ ...dto, startTime: 'ten' }, adminAbility, 1),
      ).rejects.toMatchObject({
        response: { errors: { startTime: expect.any(Array) } },
      });
    });

    it('404s for an unknown branch', async () => {
      prisma.branch.findUnique.mockResolvedValue(null);
      await expect(
        service.create({ ...dto, branchId: 99 }, adminAbility, 1),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('403s when a manager creates for a branch they do not manage', async () => {
      prisma.branch.findUnique.mockResolvedValue({ id: 2 });
      await expect(
        service.create({ ...dto, branchId: 2 }, managerOfBranch1, 1),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.coverageRequirement.create).not.toHaveBeenCalled();
    });
  });

  describe('findAll', () => {
    it('scopes by ability, filters by branch and orders by branch then start', async () => {
      await service.findAll(managerOfBranch1, 1);
      expect(prisma.coverageRequirement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            branchId: 1,
            AND: [accessibleWhere(managerOfBranch1, 'read', SUBJECT)],
          },
          orderBy: [{ branchId: 'asc' }, { startTime: 'asc' }],
        }),
      );
    });
  });

  describe('update', () => {
    it('404s when the row is out of the caller scope', async () => {
      prisma.coverageRequirement.findFirst.mockResolvedValue(null);
      await expect(
        service.update(7, { minHeadcount: 4 }, managerOfBranch1, 1),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.coverageRequirement.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 7,
            AND: [accessibleWhere(managerOfBranch1, 'update', SUBJECT)],
          },
        }),
      );
    });

    it('403s when moving a row to a branch the manager does not manage', async () => {
      prisma.coverageRequirement.findFirst.mockResolvedValue(row);
      prisma.branch.findUnique.mockResolvedValue({ id: 2 });
      await expect(
        service.update(7, { branchId: 2 }, managerOfBranch1, 1),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('validates the merged window (new end before stored start)', async () => {
      prisma.coverageRequirement.findFirst.mockResolvedValue(row);
      await expect(
        service.update(
          7,
          { endTime: '1970-01-01T09:00:00.000Z' },
          managerOfBranch1,
          1,
        ),
      ).rejects.toMatchObject({
        response: { errors: { endTime: expect.any(Array) } },
      });
    });

    it('updates only the fields sent', async () => {
      prisma.coverageRequirement.findFirst.mockResolvedValue(row);
      await service.update(7, { minHeadcount: 4 }, managerOfBranch1, 1);
      expect(prisma.coverageRequirement.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            minHeadcount: 4,
            startTime: undefined,
            endTime: undefined,
            daysOfWeek: undefined,
          }),
        }),
      );
    });
  });

  describe('remove', () => {
    it('404s when the row is out of the caller scope', async () => {
      prisma.coverageRequirement.findFirst.mockResolvedValue(null);
      await expect(service.remove(7, managerOfBranch1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.coverageRequirement.delete).not.toHaveBeenCalled();
    });

    it('deletes an in-scope row', async () => {
      prisma.coverageRequirement.findFirst.mockResolvedValue(row);
      await service.remove(7, managerOfBranch1);
      expect(prisma.coverageRequirement.delete).toHaveBeenCalledWith({
        where: { id: 7 },
      });
    });
  });
});
