/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ShiftStatus, SubShiftType } from '@prisma/client';
import { SubShiftsService } from './sub-shift.service';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CaslAbilityFactory } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { LoggerService } from '@common/logger/logger.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';

const caslAbilityFactory = new CaslAbilityFactory({
  warn: jest.fn(),
} as unknown as LoggerService);
const managerOfBranch1 = caslAbilityFactory.createForUser({
  permissions: [
    ...['create', 'read', 'update', 'delete'].map((action) => ({
      action,
      subject: 'sub-shifts',
      condition: {
        masterShift: { is: { branchId: { in: '$managedBranches' } } },
      },
    })),
  ],
  managedBranches: [1],
});
const adminAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'manage', subject: 'all' }],
});
const unscopedAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'read', subject: 'sub-shifts' }],
});
const managedBranchAbility = caslAbilityFactory.createForUser({
  permissions: [
    {
      action: 'read',
      subject: 'sub-shifts',
      condition: {
        masterShift: { is: { branchId: { in: '$managedBranches' } } },
      },
    },
  ],
  managedBranches: [1],
});

describe('SubShiftsService', () => {
  let prisma: {
    subShift: {
      create: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    masterShift: { findUnique: jest.Mock };
    subShiftTemplate: { findUnique: jest.Mock };
    $transaction: jest.Mock;
  };
  let tx: {
    assignment: { count: jest.Mock };
    subShift: { update: jest.Mock };
  };
  let auditLogs: { record: jest.Mock };
  let service: SubShiftsService;

  const masterShift = { id: 1, branchId: 1 };
  const subShift = {
    id: 1,
    masterShiftId: 1,
    subShiftTemplateId: null,
    title: 'Morning',
    type: SubShiftType.MAIN,
    startTime: new Date('2026-01-01T08:00:00Z'),
    endTime: new Date('2026-01-01T12:00:00Z'),
    maxAssignments: null,
    status: ShiftStatus.ACTIVE,
    note: null,
    isClosed: false,
    createdAt: new Date(),
    createdBy: 1,
    updatedAt: new Date(),
    updatedBy: 1,
  };

  beforeEach(() => {
    prisma = {
      subShift: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      masterShift: { findUnique: jest.fn() },
      subShiftTemplate: { findUnique: jest.fn() },
      $transaction: jest.fn((callback: (tx: unknown) => unknown) =>
        callback(tx),
      ),
    };
    tx = {
      assignment: { count: jest.fn() },
      subShift: { update: jest.fn() },
    };
    auditLogs = { record: jest.fn() };
    service = new SubShiftsService(
      prisma as unknown as PrismaService,
      auditLogs as unknown as AuditLogsService,
    );
  });

  describe('findOne', () => {
    it('throws NotFoundException when the sub shift does not exist', async () => {
      prisma.subShift.findFirst.mockResolvedValue(null);

      await expect(
        service.findOne(999, unscopedAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('scopes the lookup by the caller managed-branch ability', async () => {
      prisma.subShift.findFirst.mockResolvedValue(null);

      await expect(
        service.findOne(10, managedBranchAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.subShift.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 10,
            AND: [accessibleWhere(managedBranchAbility, 'read', 'sub-shifts')],
          }),
        }),
      );
    });
  });

  describe('findAll', () => {
    it('scopes the list by the caller managed-branch ability', async () => {
      prisma.subShift.findMany.mockResolvedValue([]);

      await service.findAll(managedBranchAbility);

      expect(prisma.subShift.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: [accessibleWhere(managedBranchAbility, 'read', 'sub-shifts')],
          }),
        }),
      );
    });
  });

  describe('create', () => {
    const dto = {
      masterShiftId: 1,
      title: 'Morning',
      type: SubShiftType.MAIN,
      startTime: '2026-01-01T08:00:00Z',
      endTime: '2026-01-01T12:00:00Z',
    };

    it('creates a sub shift', async () => {
      prisma.masterShift.findUnique.mockResolvedValue(masterShift);
      prisma.subShift.create.mockResolvedValue(subShift);
      const result = await service.create(dto, 1, adminAbility);
      expect(result.id).toBe(1);
    });

    it('throws NotFound when the master shift does not exist', async () => {
      prisma.masterShift.findUnique.mockResolvedValue(null);
      await expect(service.create(dto, 1, adminAbility)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('throws NotFound when the sub shift template does not exist', async () => {
      prisma.masterShift.findUnique.mockResolvedValue(masterShift);
      prisma.subShiftTemplate.findUnique.mockResolvedValue(null);
      await expect(
        service.create({ ...dto, subShiftTemplateId: 5 }, 1, adminAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects a sub shift template branch mismatch', async () => {
      prisma.masterShift.findUnique.mockResolvedValue(masterShift);
      prisma.subShiftTemplate.findUnique.mockResolvedValue({
        id: 5,
        branchId: 2,
      });
      await expect(
        service.create({ ...dto, subShiftTemplateId: 5 }, 1, adminAbility),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects an end time before the start time', async () => {
      prisma.masterShift.findUnique.mockResolvedValue(masterShift);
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

  describe('update', () => {
    it('throws NotFound when the sub shift does not exist', async () => {
      prisma.subShift.findFirst.mockResolvedValue(null);
      await expect(
        service.update(99, { title: 'Evening' }, 1, adminAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('updates a sub shift', async () => {
      prisma.subShift.findFirst.mockResolvedValue(subShift);
      prisma.masterShift.findUnique.mockResolvedValue(masterShift);
      prisma.subShift.update.mockResolvedValue({
        ...subShift,
        title: 'Evening',
      });
      const result = await service.update(
        1,
        { title: 'Evening' },
        1,
        adminAbility,
      );
      expect(result.title).toBe('Evening');
    });
  });

  describe('requiredHeadcount', () => {
    const dto = {
      masterShiftId: 1,
      title: 'Tối',
      type: SubShiftType.MAIN,
      startTime: '2026-11-30T16:00:00.000Z',
      endTime: '2026-11-30T21:30:00.000Z',
    };

    it('stores the headcount on create', async () => {
      prisma.masterShift.findUnique.mockResolvedValue(masterShift);
      prisma.subShift.create.mockResolvedValue({
        ...subShift,
        requiredHeadcount: 2,
      });
      const result = await service.create(
        { ...dto, requiredHeadcount: 2 },
        1,
        adminAbility,
      );
      expect(prisma.subShift.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ requiredHeadcount: 2 }),
        }),
      );
      expect(result.requiredHeadcount).toBe(2);
    });

    it('rejects a headcount above maxAssignments on create', async () => {
      prisma.masterShift.findUnique.mockResolvedValue(masterShift);
      await expect(
        service.create(
          { ...dto, requiredHeadcount: 3, maxAssignments: 2 },
          1,
          adminAbility,
        ),
      ).rejects.toMatchObject({
        response: { errors: { requiredHeadcount: expect.any(Array) } },
      });
    });

    it('checks the merged values on update', async () => {
      prisma.subShift.findFirst.mockResolvedValue({
        ...subShift,
        maxAssignments: 1,
      });
      prisma.masterShift.findUnique.mockResolvedValue(masterShift);
      await expect(
        service.update(1, { requiredHeadcount: 2 }, 1, adminAbility),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.subShift.update).not.toHaveBeenCalled();
    });
  });

  describe('managed-branch write scope', () => {
    const dto = {
      masterShiftId: 2,
      title: 'Tối',
      type: SubShiftType.MAIN,
      startTime: '2026-11-30T16:00:00Z',
      endTime: '2026-11-30T21:30:00Z',
    };

    it('allows creating under a managed-branch master shift', async () => {
      prisma.masterShift.findUnique.mockResolvedValue(masterShift);
      prisma.subShift.create.mockResolvedValue(subShift);
      await service.create({ ...dto, masterShiftId: 1 }, 1, managerOfBranch1);
      expect(prisma.subShift.create).toHaveBeenCalled();
    });

    it('403s creating under a master shift of an unmanaged branch', async () => {
      prisma.masterShift.findUnique.mockResolvedValue({ id: 2, branchId: 2 });
      await expect(
        service.create(dto, 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.subShift.create).not.toHaveBeenCalled();
    });

    it('404s updating or deleting outside scope', async () => {
      prisma.subShift.findFirst.mockResolvedValue(null);
      await expect(
        service.update(1, { title: 'X' }, 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.remove(1, managerOfBranch1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('403s moving to a master shift of an unmanaged branch', async () => {
      prisma.subShift.findFirst.mockResolvedValue(subShift);
      prisma.masterShift.findUnique.mockResolvedValue({ id: 2, branchId: 2 });
      await expect(
        service.update(1, { masterShiftId: 2 }, 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('remove', () => {
    it('throws NotFound when the sub shift does not exist', async () => {
      prisma.subShift.findFirst.mockResolvedValue(null);
      await expect(service.remove(99, adminAbility)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('deletes a sub shift', async () => {
      prisma.subShift.findFirst.mockResolvedValue(subShift);
      const result = await service.remove(1, adminAbility);
      expect(prisma.subShift.delete).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(result.message).toBeDefined();
    });
  });

  describe('setClosed', () => {
    it('closes an unstaffed khung and audits before/after', async () => {
      prisma.subShift.findFirst.mockResolvedValue(subShift);
      tx.assignment.count.mockResolvedValue(0);
      const closed = { ...subShift, isClosed: true };
      tx.subShift.update.mockResolvedValue(closed);

      const result = await service.setClosed(1, true, 7, adminAbility);

      expect(result.isClosed).toBe(true);
      expect(tx.assignment.count).toHaveBeenCalledWith({
        where: { subShiftId: 1 },
      });
      expect(auditLogs.record).toHaveBeenCalledWith(
        {
          actorId: 7,
          action: 'close',
          subject: 'sub-shifts',
          entityId: 1,
          before: subShift,
          after: closed,
        },
        tx,
      );
    });

    it('409s closing a staffed khung', async () => {
      prisma.subShift.findFirst.mockResolvedValue(subShift);
      tx.assignment.count.mockResolvedValue(2);
      await expect(service.setClosed(1, true, 7, adminAbility)).rejects.toThrow(
        new ConflictException('Khung đã có người, gỡ phân ca trước khi đóng'),
      );
      expect(tx.subShift.update).not.toHaveBeenCalled();
      expect(auditLogs.record).not.toHaveBeenCalled();
    });

    it('always reopens', async () => {
      prisma.subShift.findFirst.mockResolvedValue({
        ...subShift,
        isClosed: true,
      });
      tx.subShift.update.mockResolvedValue(subShift);
      await service.setClosed(1, false, 7, adminAbility);
      expect(tx.assignment.count).not.toHaveBeenCalled();
      expect(auditLogs.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'reopen' }),
        tx,
      );
    });

    it('does nothing when the flag is unchanged', async () => {
      prisma.subShift.findFirst.mockResolvedValue(subShift);
      await service.setClosed(1, false, 7, adminAbility);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(auditLogs.record).not.toHaveBeenCalled();
    });

    it('404s a khung of an unmanaged branch', async () => {
      prisma.subShift.findFirst.mockResolvedValue(null);
      await expect(
        service.setClosed(1, true, 7, managerOfBranch1),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.subShift.findFirst.mock.calls[0][0].where).toEqual({
        id: 1,
        AND: [accessibleWhere(managerOfBranch1, 'update', 'sub-shifts')],
      });
    });
  });
});
