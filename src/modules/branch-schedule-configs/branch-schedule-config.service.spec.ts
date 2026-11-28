/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BranchScheduleConfigService } from './branch-schedule-config.service';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CaslAbilityFactory } from '@modules/casl/casl-ability.factory';
import { LoggerService } from '@common/logger/logger.service';

const caslAbilityFactory = new CaslAbilityFactory({
  warn: jest.fn(),
} as unknown as LoggerService);
const adminAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'manage', subject: 'all' }],
});
const unscopedAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'read', subject: 'branch-schedule-configs' }],
});

const p2002 = new Prisma.PrismaClientKnownRequestError('unique', {
  code: 'P2002',
  clientVersion: 'test',
});
const p2025 = new Prisma.PrismaClientKnownRequestError('missing', {
  code: 'P2025',
  clientVersion: 'test',
});

describe('BranchScheduleConfigService', () => {
  let prisma: {
    branchScheduleConfig: {
      create: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
  };
  let service: BranchScheduleConfigService;

  const config = {
    id: 1,
    branchId: 2,
    allowCustomAvailabilityTime: false,
    availabilityOpenDaysBefore: 7,
    availabilityCloseHoursBefore: 12,
    scheduleGenerationDay: 25,
    note: null,
    createdAt: new Date(),
    createdBy: 1,
    updatedAt: new Date(),
    updatedBy: 1,
  };

  beforeEach(() => {
    prisma = {
      branchScheduleConfig: {
        create: jest.fn(),
        findMany: jest.fn(),
        // In-scope lookup used by update/remove; individual tests override it.
        findFirst: jest.fn().mockResolvedValue(config),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };
    service = new BranchScheduleConfigService(
      prisma as unknown as PrismaService,
    );
  });

  it('creates a config', async () => {
    prisma.branchScheduleConfig.create.mockResolvedValue(config);
    const result = await service.create({ branchId: 2 }, 1, adminAbility);
    expect(result.branchId).toBe(2);
  });

  it('rejects a duplicate config for a branch (P2002 -> 400)', async () => {
    prisma.branchScheduleConfig.create.mockRejectedValue(p2002);
    await expect(
      service.create({ branchId: 2 }, 1, adminAbility),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('throws NotFound for a missing config by id', async () => {
    prisma.branchScheduleConfig.findFirst.mockResolvedValue(null);
    await expect(service.findOne(99, unscopedAbility)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns the config for a branch', async () => {
    prisma.branchScheduleConfig.findFirst.mockResolvedValue(config);
    const result = await service.findByBranch(2, unscopedAbility);
    expect(result.branchId).toBe(2);
    expect(prisma.branchScheduleConfig.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ branchId: 2 }),
      }),
    );
  });

  it('throws NotFound when a branch has no config', async () => {
    prisma.branchScheduleConfig.findFirst.mockResolvedValue(null);
    await expect(
      service.findByBranch(2, unscopedAbility),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates a config', async () => {
    prisma.branchScheduleConfig.update.mockResolvedValue({
      ...config,
      scheduleGenerationDay: 1,
    });
    const result = await service.update(
      1,
      { scheduleGenerationDay: 1 },
      1,
      adminAbility,
    );
    expect(result.scheduleGenerationDay).toBe(1);
  });

  it('stores and returns maxKhungPerDay', async () => {
    prisma.branchScheduleConfig.update.mockResolvedValue({
      ...config,
      maxKhungPerDay: 2,
    });
    const result = await service.update(
      1,
      { maxKhungPerDay: 2 },
      1,
      adminAbility,
    );
    expect(prisma.branchScheduleConfig.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ maxKhungPerDay: 2 }),
      }),
    );
    expect(result.maxKhungPerDay).toBe(2);
  });

  it('throws NotFound updating a missing config (P2025)', async () => {
    prisma.branchScheduleConfig.update.mockRejectedValue(p2025);
    await expect(
      service.update(99, { note: 'x' }, 1, adminAbility),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes a config', async () => {
    prisma.branchScheduleConfig.delete.mockResolvedValue(config);
    await service.remove(1, adminAbility);
    expect(prisma.branchScheduleConfig.delete).toHaveBeenCalledWith({
      where: { id: 1 },
    });
  });

  it('throws NotFound deleting a missing config (P2025)', async () => {
    prisma.branchScheduleConfig.delete.mockRejectedValue(p2025);
    await expect(service.remove(99, adminAbility)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  describe('managed-branch write scope', () => {
    const managerOfBranch1 = caslAbilityFactory.createForUser({
      permissions: ['create', 'read', 'update', 'delete'].map((action) => ({
        action,
        subject: 'branch-schedule-configs',
        condition: { branchId: { in: '$managedBranches' } },
      })),
      managedBranches: [1],
    });

    it('403s creating a config for an unmanaged branch', async () => {
      await expect(
        service.create({ branchId: 2 }, 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.branchScheduleConfig.create).not.toHaveBeenCalled();
    });

    it('404s updating or deleting a config outside scope', async () => {
      prisma.branchScheduleConfig.findFirst.mockResolvedValue(null);
      await expect(
        service.update(1, { maxKhungPerDay: 2 }, 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.remove(1, managerOfBranch1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.branchScheduleConfig.update).not.toHaveBeenCalled();
      expect(prisma.branchScheduleConfig.delete).not.toHaveBeenCalled();
    });
  });
});
