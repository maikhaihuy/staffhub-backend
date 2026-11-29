/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ShiftStatus, SubShiftType, TaskType } from '@prisma/client';
import { MasterShiftsService } from './master-shift.service';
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
    ...['create', 'read', 'update', 'delete', 'generate'].map((action) => ({
      action,
      subject: 'master-shifts',
      condition: { branchId: { in: '$managedBranches' } },
    })),
  ],
  managedBranches: [1],
});
const adminAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'manage', subject: 'all' }],
});
const unscopedAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'read', subject: 'master-shifts' }],
});
const managedBranchAbility = caslAbilityFactory.createForUser({
  permissions: [
    {
      action: 'read',
      subject: 'master-shifts',
      condition: { branchId: { in: '$managedBranches' } },
    },
  ],
  managedBranches: [1],
});

const p2002 = new Prisma.PrismaClientKnownRequestError('unique', {
  code: 'P2002',
  clientVersion: 'test',
});

describe('MasterShiftsService', () => {
  let tx: {
    masterShift: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
    };
    assignment: { count: jest.Mock };
    subShift: { create: jest.Mock };
    task: { create: jest.Mock };
  };
  let prisma: {
    masterShift: {
      create: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    masterShiftTemplate: { findUnique: jest.Mock };
    branch: { findUnique: jest.Mock };
    $transaction: jest.Mock;
  };
  let service: MasterShiftsService;
  let auditLogs: { record: jest.Mock };

  const shift = {
    id: 1,
    branchId: 1,
    masterShiftTemplateId: null,
    workDate: new Date('2026-01-01'),
    title: 'Morning',
    startTime: new Date('2026-01-01T08:00:00Z'),
    endTime: new Date('2026-01-01T17:00:00Z'),
    status: ShiftStatus.ACTIVE,
    note: null,
    publishedAt: null,
    isClosed: false,
    createdAt: new Date(),
    createdBy: 1,
    updatedAt: new Date(),
    updatedBy: 1,
  };

  beforeEach(() => {
    tx = {
      masterShift: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      assignment: { count: jest.fn() },
      subShift: { create: jest.fn() },
      task: { create: jest.fn() },
    };
    prisma = {
      masterShift: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      masterShiftTemplate: { findUnique: jest.fn() },
      branch: { findUnique: jest.fn() },
      $transaction: jest.fn((callback: (tx: unknown) => unknown) =>
        callback(tx),
      ),
    };
    auditLogs = { record: jest.fn() };
    service = new MasterShiftsService(
      prisma as unknown as PrismaService,
      auditLogs as unknown as AuditLogsService,
    );
  });

  describe('create', () => {
    const dto = {
      branchId: 1,
      workDate: '2026-01-01',
      title: 'Morning',
      startTime: '2026-01-01T08:00:00Z',
      endTime: '2026-01-01T17:00:00Z',
    };

    it('creates a master shift', async () => {
      prisma.branch.findUnique.mockResolvedValue({ id: 1 });
      prisma.masterShift.create.mockResolvedValue(shift);
      const result = await service.create(dto, 1, adminAbility);
      expect(result.id).toBe(1);
    });

    it('throws NotFound when the branch does not exist', async () => {
      prisma.branch.findUnique.mockResolvedValue(null);
      await expect(service.create(dto, 1, adminAbility)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejects an end time before the start time', async () => {
      prisma.branch.findUnique.mockResolvedValue({ id: 1 });
      await expect(
        service.create(
          {
            ...dto,
            startTime: '2026-01-01T17:00:00Z',
            endTime: '2026-01-01T08:00:00Z',
          },
          1,
          adminAbility,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a duplicate branch+date+title (P2002 -> 400)', async () => {
      prisma.branch.findUnique.mockResolvedValue({ id: 1 });
      prisma.masterShift.create.mockRejectedValue(p2002);
      await expect(service.create(dto, 1, adminAbility)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('validates the template branch instead of a bare branch when a template is given', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue({
        id: 5,
        branchId: 2,
      });
      await expect(
        service.create({ ...dto, masterShiftTemplateId: 5 }, 1, adminAbility),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.branch.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('generateFromTemplate', () => {
    it('creates the master shift, its sub shifts, and shared + dedicated tasks', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue({
        id: 5,
        branchId: 1,
        name: 'Standard Day',
        startTime: new Date('1970-01-01T08:00:00Z'),
        endTime: new Date('1970-01-01T17:00:00Z'),
        subShiftTemplates: [
          {
            id: 20,
            name: 'Morning Sub',
            type: SubShiftType.MAIN,
            startTime: new Date('1970-01-01T08:00:00Z'),
            endTime: new Date('1970-01-01T12:00:00Z'),
            maxAssignments: 3,
          },
        ],
        taskTemplates: [
          {
            id: 30,
            type: TaskType.SHARED_MANDATORY,
            subShiftTemplateId: null,
            title: 'Open shop',
            description: null,
            sortOrder: 0,
            note: null,
          },
          {
            id: 31,
            type: TaskType.DEDICATED,
            subShiftTemplateId: 20,
            title: 'Clean counter',
            description: null,
            sortOrder: 1,
            note: null,
          },
        ],
      });
      tx.masterShift.create.mockResolvedValue({ id: 100 });
      tx.subShift.create.mockResolvedValue({ id: 200, subShiftTemplateId: 20 });
      tx.masterShift.findUnique.mockResolvedValue(shift);

      const result = await service.generateFromTemplate(
        5,
        '2026-01-01',
        1,
        adminAbility,
      );

      expect(result.id).toBe(1);
      expect(tx.masterShift.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            branchId: 1,
            masterShiftTemplateId: 5,
          }),
        }),
      );
      // A generated day starts as a draft (Nháp): publishedAt/isClosed are
      // left to their column defaults (null / false).
      const masterShiftData = tx.masterShift.create.mock.calls[0][0].data;
      expect(masterShiftData).not.toHaveProperty('publishedAt');
      expect(masterShiftData).not.toHaveProperty('isClosed');
      expect(tx.subShift.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            masterShiftId: 100,
            subShiftTemplateId: 20,
          }),
        }),
      );
      // Shared task attaches to the master shift, not a sub shift.
      expect(tx.task.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            masterShiftId: 100,
            subShiftId: undefined,
            type: TaskType.SHARED_MANDATORY,
          }),
        }),
      );
      // Dedicated task attaches to the matching sub shift, not the master shift.
      expect(tx.task.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            masterShiftId: undefined,
            subShiftId: 200,
            type: TaskType.DEDICATED,
          }),
        }),
      );
    });

    it('keeps template wall-clock times regardless of the server timezone', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue({
        id: 6,
        branchId: 1,
        name: 'Ngày',
        startTime: new Date('1970-01-01T08:00:00Z'),
        endTime: new Date('1970-01-01T21:30:00Z'),
        subShiftTemplates: [
          {
            id: 21,
            name: 'Tối',
            type: SubShiftType.MAIN,
            startTime: new Date('1970-01-01T16:00:00Z'),
            endTime: new Date('1970-01-01T21:30:00Z'),
            maxAssignments: 2,
            requiredHeadcount: 2,
          },
        ],
        taskTemplates: [],
      });
      tx.masterShift.create.mockResolvedValue({ id: 101 });
      tx.subShift.create.mockResolvedValue({ id: 201, subShiftTemplateId: 21 });
      tx.masterShift.findUnique.mockResolvedValue(shift);

      await service.generateFromTemplate(6, '2026-11-30', 1, adminAbility);

      expect(tx.masterShift.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            workDate: new Date('2026-11-30T00:00:00.000Z'),
            startTime: new Date('2026-11-30T08:00:00.000Z'),
            endTime: new Date('2026-11-30T21:30:00.000Z'),
          }),
        }),
      );
      expect(tx.subShift.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            startTime: new Date('2026-11-30T16:00:00.000Z'),
            endTime: new Date('2026-11-30T21:30:00.000Z'),
            requiredHeadcount: 2,
          }),
        }),
      );
    });

    it('throws NotFound when the template does not exist', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(null);
      await expect(
        service.generateFromTemplate(999, '2026-01-01', 1, adminAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('findAll', () => {
    it('scopes the list by the caller managed-branch ability', async () => {
      prisma.masterShift.findMany.mockResolvedValue([]);
      await service.findAll(managedBranchAbility);
      expect(prisma.masterShift.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: [
              accessibleWhere(managedBranchAbility, 'read', 'master-shifts'),
            ],
          }),
        }),
      );
    });
  });

  describe('findOne', () => {
    it('throws NotFound when the master shift does not exist', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(null);
      await expect(
        service.findOne(999, unscopedAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('scopes the lookup by the caller managed-branch ability', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(null);
      await expect(
        service.findOne(1, managedBranchAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.masterShift.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 1,
            AND: [
              accessibleWhere(managedBranchAbility, 'read', 'master-shifts'),
            ],
          }),
        }),
      );
    });
  });

  describe('update', () => {
    it('throws NotFound when the master shift does not exist', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(null);
      await expect(
        service.update(99, { title: 'Evening' }, 1, adminAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('throws NotFound when reassigning to a missing branch', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(shift);
      prisma.branch.findUnique.mockResolvedValue(null);
      await expect(
        service.update(1, { branchId: 999 }, 1, adminAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('updates a master shift', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(shift);
      prisma.masterShift.update.mockResolvedValue({
        ...shift,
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

  describe('managed-branch write scope', () => {
    it('403s creating for an unmanaged branch', async () => {
      prisma.branch.findUnique.mockResolvedValue({ id: 2 });
      await expect(
        service.create(
          {
            branchId: 2,
            workDate: '2026-11-30',
            title: 'Ngày',
            startTime: '2026-11-30T08:00:00Z',
            endTime: '2026-11-30T21:30:00Z',
          },
          1,
          managerOfBranch1,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.masterShift.create).not.toHaveBeenCalled();
    });

    it('403s generating from another branch template', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue({
        id: 9,
        branchId: 2,
        name: 'Ngày',
        startTime: new Date('1970-01-01T08:00:00Z'),
        endTime: new Date('1970-01-01T21:30:00Z'),
        subShiftTemplates: [],
        taskTemplates: [],
      });
      await expect(
        service.generateFromTemplate(9, '2026-11-30', 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('404s updating or deleting outside scope', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(null);
      await expect(
        service.update(1, { title: 'X' }, 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.remove(1, managerOfBranch1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('403s moving a shift to an unmanaged branch', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(shift);
      prisma.branch.findUnique.mockResolvedValue({ id: 2 });
      await expect(
        service.update(1, { branchId: 2 }, 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('remove', () => {
    it('throws NotFound when the master shift does not exist', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(null);
      await expect(service.remove(99, adminAbility)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('deletes a master shift', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(shift);
      const result = await service.remove(1, adminAbility);
      expect(prisma.masterShift.delete).toHaveBeenCalledWith({
        where: { id: 1 },
      });
      expect(result.message).toBeDefined();
    });
  });

  describe('setClosed', () => {
    it('closes an unstaffed day and audits it inside the transaction', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(shift);
      tx.assignment.count.mockResolvedValue(0);
      tx.masterShift.update.mockResolvedValue({ ...shift, isClosed: true });

      const result = await service.setClosed(1, true, 7, adminAbility);

      expect(result.isClosed).toBe(true);
      expect(result.publishedAt).toBeNull();
      expect(tx.assignment.count).toHaveBeenCalledWith({
        where: { subShift: { masterShiftId: 1 } },
      });
      expect(tx.masterShift.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 1 },
          data: { isClosed: true, updatedBy: 7 },
        }),
      );
      expect(auditLogs.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 7,
          action: 'close',
          subject: 'master-shifts',
          entityId: 1,
        }),
        tx,
      );
    });

    it('409s closing a day that has assignments', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(shift);
      tx.assignment.count.mockResolvedValue(2);

      await expect(service.setClosed(1, true, 7, adminAbility)).rejects.toThrow(
        new ConflictException('Khung đã có người, gỡ phân ca trước khi đóng'),
      );
      expect(tx.masterShift.update).not.toHaveBeenCalled();
      expect(auditLogs.record).not.toHaveBeenCalled();
    });

    it('reopens without checking assignments', async () => {
      prisma.masterShift.findFirst.mockResolvedValue({
        ...shift,
        isClosed: true,
      });
      tx.masterShift.update.mockResolvedValue(shift);

      await service.setClosed(1, false, 7, adminAbility);

      expect(tx.assignment.count).not.toHaveBeenCalled();
      expect(auditLogs.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'reopen' }),
        tx,
      );
    });

    it('is a no-op without audit when the flag is unchanged', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(shift);
      const result = await service.setClosed(1, false, 7, adminAbility);
      expect(result.isClosed).toBe(false);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(auditLogs.record).not.toHaveBeenCalled();
    });

    it('404s outside the caller scope', async () => {
      prisma.masterShift.findFirst.mockResolvedValue(null);
      await expect(
        service.setClosed(1, true, 7, managerOfBranch1),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.masterShift.findFirst.mock.calls[0][0].where).toEqual({
        id: 1,
        AND: [accessibleWhere(managerOfBranch1, 'update', 'master-shifts')],
      });
    });
  });
});
