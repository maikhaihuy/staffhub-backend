/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ShiftStatus, SubShiftType } from '@prisma/client';
import { SubShiftTemplatesService } from './sub-shift-template.service';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CaslAbilityFactory } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { LoggerService } from '@common/logger/logger.service';

const caslAbilityFactory = new CaslAbilityFactory({
  warn: jest.fn(),
} as unknown as LoggerService);
const managerOfBranch1 = caslAbilityFactory.createForUser({
  permissions: [
    ...['create', 'read', 'update', 'delete'].map((action) => ({
      action,
      subject: 'sub-shift-templates',
      condition: { branchId: { in: '$managedBranches' } },
    })),
  ],
  managedBranches: [1],
});
const adminAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'manage', subject: 'all' }],
});
const unscopedAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'read', subject: 'sub-shift-templates' }],
});
const managedBranchAbility = caslAbilityFactory.createForUser({
  permissions: [
    {
      action: 'read',
      subject: 'sub-shift-templates',
      condition: { branchId: { in: '$managedBranches' } },
    },
  ],
  managedBranches: [1],
});

describe('SubShiftTemplatesService', () => {
  let prisma: {
    subShiftTemplate: {
      create: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    masterShiftTemplate: { findUnique: jest.Mock };
  };
  let service: SubShiftTemplatesService;

  const masterTemplate = { id: 10, branchId: 1 };
  const template = {
    id: 1,
    branchId: 1,
    masterShiftTemplateId: 10,
    name: 'Morning Sub',
    type: SubShiftType.MAIN,
    startTime: new Date('2026-01-01T08:00:00Z'),
    endTime: new Date('2026-01-01T12:00:00Z'),
    maxAssignments: null,
    sortOrder: 0,
    status: ShiftStatus.ACTIVE,
    note: null,
    createdAt: new Date(),
    createdBy: 1,
    updatedAt: new Date(),
    updatedBy: 1,
  };

  beforeEach(() => {
    prisma = {
      subShiftTemplate: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      masterShiftTemplate: { findUnique: jest.fn() },
    };
    service = new SubShiftTemplatesService(prisma as unknown as PrismaService);
  });

  describe('create', () => {
    const dto = {
      branchId: 1,
      masterShiftTemplateId: 10,
      name: 'Morning Sub',
      type: SubShiftType.MAIN,
      startTime: '2026-01-01T08:00:00Z',
      endTime: '2026-01-01T12:00:00Z',
    };

    it('creates a sub shift template', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(masterTemplate);
      prisma.subShiftTemplate.create.mockResolvedValue(template);
      const result = await service.create(dto, 1, adminAbility);
      expect(result.id).toBe(1);
    });

    it('throws NotFound when the master shift template does not exist', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(null);
      await expect(service.create(dto, 1, adminAbility)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejects a branch mismatch against the master shift template', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue({
        id: 10,
        branchId: 2,
      });
      await expect(service.create(dto, 1, adminAbility)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects an end time before the start time', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(masterTemplate);
      await expect(
        service.create(
          {
            ...dto,
            startTime: '2026-01-01T12:00:00Z',
            endTime: '2026-01-01T08:00:00Z',
          },
          1,
          adminAbility,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('findAll', () => {
    it('scopes the list by the caller managed-branch ability', async () => {
      prisma.subShiftTemplate.findMany.mockResolvedValue([]);
      await service.findAll(managedBranchAbility);
      expect(prisma.subShiftTemplate.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: [
              accessibleWhere(
                managedBranchAbility,
                'read',
                'sub-shift-templates',
              ),
            ],
          }),
        }),
      );
    });
  });

  describe('findOne', () => {
    it('throws NotFound when the template does not exist', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue(null);
      await expect(
        service.findOne(999, unscopedAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('scopes the lookup by the caller managed-branch ability', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue(null);
      await expect(
        service.findOne(1, managedBranchAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.subShiftTemplate.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 1,
            AND: [
              accessibleWhere(
                managedBranchAbility,
                'read',
                'sub-shift-templates',
              ),
            ],
          }),
        }),
      );
    });
  });

  describe('update', () => {
    it('throws NotFound when the template does not exist', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue(null);
      await expect(
        service.update(99, { name: 'Evening Sub' }, 1, adminAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects a branch mismatch when reassigning master shift template', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue(template);
      prisma.masterShiftTemplate.findUnique.mockResolvedValue({
        id: 20,
        branchId: 2,
      });
      await expect(
        service.update(1, { masterShiftTemplateId: 20 }, 1, adminAbility),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('updates a sub shift template', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue(template);
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(masterTemplate);
      prisma.subShiftTemplate.update.mockResolvedValue({
        ...template,
        name: 'Evening Sub',
      });
      const result = await service.update(
        1,
        { name: 'Evening Sub' },
        1,
        adminAbility,
      );
      expect(result.name).toBe('Evening Sub');
    });
  });

  describe('requiredHeadcount', () => {
    const dto = {
      branchId: 1,
      masterShiftTemplateId: 10,
      name: 'Sáng',
      type: SubShiftType.MAIN,
      startTime: '1970-01-01T08:00:00.000Z',
      endTime: '1970-01-01T12:00:00.000Z',
    };

    it('stores and returns the headcount on create', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(masterTemplate);
      prisma.subShiftTemplate.create.mockResolvedValue({
        ...template,
        requiredHeadcount: 2,
      });
      const result = await service.create(
        { ...dto, requiredHeadcount: 2 },
        1,
        adminAbility,
      );
      expect(prisma.subShiftTemplate.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ requiredHeadcount: 2 }),
        }),
      );
      expect(result.requiredHeadcount).toBe(2);
      expect(result.maxAssignments).toBeNull();
    });

    it('rejects a headcount above maxAssignments on create', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(masterTemplate);
      await expect(
        service.create(
          { ...dto, requiredHeadcount: 3, maxAssignments: 2 },
          1,
          adminAbility,
        ),
      ).rejects.toMatchObject({
        response: { errors: { requiredHeadcount: expect.any(Array) } },
      });
      expect(prisma.subShiftTemplate.create).not.toHaveBeenCalled();
    });

    it('checks the merged values on update (stored ceiling, new headcount)', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue({
        ...template,
        maxAssignments: 2,
      });
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(masterTemplate);
      await expect(
        service.update(1, { requiredHeadcount: 3 }, 1, adminAbility),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.subShiftTemplate.update).not.toHaveBeenCalled();
    });

    it('allows clearing the ceiling while keeping the headcount', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue({
        ...template,
        maxAssignments: 2,
        requiredHeadcount: 2,
      });
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(masterTemplate);
      prisma.subShiftTemplate.update.mockResolvedValue({
        ...template,
        requiredHeadcount: 3,
      });
      await service.update(
        1,
        { maxAssignments: 3, requiredHeadcount: 3 },
        1,
        adminAbility,
      );
      expect(prisma.subShiftTemplate.update).toHaveBeenCalled();
    });
  });

  describe('managed-branch write scope', () => {
    it('403s creating under an unmanaged branch', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue({
        id: 20,
        branchId: 2,
      });
      await expect(
        service.create(
          {
            branchId: 2,
            masterShiftTemplateId: 20,
            name: 'Sáng',
            type: SubShiftType.MAIN,
            startTime: '1970-01-01T08:00:00Z',
            endTime: '1970-01-01T12:00:00Z',
          },
          1,
          managerOfBranch1,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.subShiftTemplate.create).not.toHaveBeenCalled();
    });

    it('404s updating or deleting outside scope', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue(null);
      await expect(
        service.update(1, { name: 'X' }, 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.remove(1, managerOfBranch1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('403s moving to a master template of an unmanaged branch', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue(template);
      prisma.masterShiftTemplate.findUnique.mockResolvedValue({
        id: 20,
        branchId: 2,
      });
      await expect(
        service.update(
          1,
          { branchId: 2, masterShiftTemplateId: 20 },
          1,
          managerOfBranch1,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('remove', () => {
    it('throws NotFound when the template does not exist', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue(null);
      await expect(service.remove(99, adminAbility)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('deletes a sub shift template', async () => {
      prisma.subShiftTemplate.findFirst.mockResolvedValue(template);
      const result = await service.remove(1, adminAbility);
      expect(prisma.subShiftTemplate.delete).toHaveBeenCalledWith({
        where: { id: 1 },
      });
      expect(result.message).toBeDefined();
    });
  });
});
