/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TaskStatus, TaskType } from '@prisma/client';
import { TasksService } from './task.service';
import { PrismaService } from '../prisma/prisma.service';
import { CaslAbilityFactory } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { LoggerService } from '@common/logger/logger.service';
import type { JsonObject } from '@common/guards/permission-condition.helper';

const caslAbilityFactory = new CaslAbilityFactory({
  warn: jest.fn(),
} as unknown as LoggerService);
const adminAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'manage', subject: 'all' }],
});
const unscopedAbility = caslAbilityFactory.createForUser({
  permissions: [{ action: 'read', subject: 'tasks' }],
});
const TASK_MANAGED_BRANCH_CONDITION: JsonObject = {
  OR: [
    { masterShift: { is: { branchId: { in: '$managedBranches' } } } },
    {
      subShift: {
        is: { masterShift: { is: { branchId: { in: '$managedBranches' } } } },
      },
    },
  ],
};
const managedBranchAbility = caslAbilityFactory.createForUser({
  permissions: [
    {
      action: 'read',
      subject: 'tasks',
      condition: TASK_MANAGED_BRANCH_CONDITION,
    },
  ],
  managedBranches: [1],
});

const employeeAbility = caslAbilityFactory.createForUser({
  employeeId: 7,
  permissions: [{ action: 'complete', subject: 'tasks' }],
});
const managerOfBranch1Update = caslAbilityFactory.createForUser({
  permissions: [
    { action: 'complete', subject: 'tasks' },
    {
      action: 'update',
      subject: 'tasks',
      condition: TASK_MANAGED_BRANCH_CONDITION,
    },
  ],
  managedBranches: [1],
});

describe('TasksService', () => {
  let prisma: Partial<PrismaService>;
  let service: TasksService;

  beforeEach(() => {
    prisma = {
      task: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      } as any,
      subShift: { findUnique: jest.fn() } as any,
      masterShift: { findUnique: jest.fn() } as any,
      user: { findUnique: jest.fn() } as any,
      assignment: { findFirst: jest.fn() } as any,
      $transaction: jest.fn((callback: (prism: unknown) => unknown) =>
        callback(prisma),
      ),
    };
    service = new TasksService(prisma as PrismaService);
  });

  describe('create', () => {
    it('creates a dedicated task once its sub shift is validated', async () => {
      (prisma.subShift as any).findUnique.mockResolvedValue({
        id: 2,
        masterShift: { branchId: 1 },
      });
      (prisma.task as any).create.mockResolvedValue({
        id: 10,
        taskTemplateId: null,
        masterShiftId: null,
        subShiftId: 2,
        title: 'Clean counter',
        description: null,
        type: TaskType.DEDICATED,
        status: TaskStatus.PENDING,
        sortOrder: 0,
        dueAt: null,
        note: null,
        taskTemplate: null,
        masterShift: null,
        subShift: { id: 2, title: 'Morning', masterShiftId: 1 },
        completion: null,
        createdAt: new Date(),
        createdBy: 99,
        updatedAt: new Date(),
        updatedBy: 99,
      });

      const result = await service.create(
        {
          subShiftId: 2,
          title: 'Clean counter',
          type: TaskType.DEDICATED,
        } as any,
        99,
        adminAbility,
      );

      expect(result.id).toBe(10);
      expect((prisma.task as any).create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            subShiftId: 2,
            type: TaskType.DEDICATED,
            createdBy: 99,
            updatedBy: 99,
          }),
        }),
      );
    });
  });

  describe('findOne', () => {
    it('throws NotFoundException when the task does not exist', async () => {
      (prisma.task as any).findFirst.mockResolvedValue(null);

      await expect(
        service.findOne(999, unscopedAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('scopes the lookup by the caller managed-branch ability', async () => {
      (prisma.task as any).findFirst.mockResolvedValue(null);

      await expect(
        service.findOne(10, managedBranchAbility),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect((prisma.task as any).findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 10,
            AND: [accessibleWhere(managedBranchAbility, 'read', 'tasks')],
          }),
        }),
      );
    });
  });

  describe('findAll', () => {
    it('scopes the list by the caller managed-branch ability', async () => {
      (prisma.task as any).findMany.mockResolvedValue([]);

      await service.findAll(managedBranchAbility);

      expect((prisma.task as any).findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: [accessibleWhere(managedBranchAbility, 'read', 'tasks')],
          }),
        }),
      );
    });
  });

  describe('update', () => {
    it('re-validates scope against the merged dto before updating', async () => {
      (prisma.task as any).findFirst.mockResolvedValue({
        id: 10,
        taskTemplateId: null,
        masterShiftId: 1,
        subShiftId: null,
        title: 'Open shop',
        description: null,
        type: TaskType.SHARED_MANDATORY,
        status: TaskStatus.PENDING,
        sortOrder: 0,
        dueAt: null,
        note: null,
        taskTemplate: null,
        masterShift: { id: 1, title: 'Morning', workDate: new Date() },
        subShift: null,
        completion: null,
        createdAt: new Date(),
        createdBy: 99,
        updatedAt: new Date(),
        updatedBy: 99,
      });
      (prisma.masterShift as any).findUnique.mockResolvedValue({
        id: 1,
        branchId: 1,
      });
      (prisma.task as any).update.mockResolvedValue({
        id: 10,
        taskTemplateId: null,
        masterShiftId: 1,
        subShiftId: null,
        title: 'Open shop (updated)',
        description: null,
        type: TaskType.SHARED_MANDATORY,
        status: TaskStatus.PENDING,
        sortOrder: 0,
        dueAt: null,
        note: null,
        taskTemplate: null,
        masterShift: { id: 1, title: 'Morning', workDate: new Date() },
        subShift: null,
        completion: null,
        createdAt: new Date(),
        createdBy: 99,
        updatedAt: new Date(),
        updatedBy: 99,
      });

      const result = await service.update(
        10,
        { title: 'Open shop (updated)' } as any,
        99,
        adminAbility,
      );

      expect(result.title).toBe('Open shop (updated)');
      expect((prisma.masterShift as any).findUnique).toHaveBeenCalledWith({
        where: { id: 1 },
      });
    });
  });

  describe('complete', () => {
    it('marks the task completed and upserts a TaskCompletion for an assigned employee', async () => {
      (prisma.task as any).findUnique.mockResolvedValue({
        id: 10,
        taskTemplateId: null,
        masterShiftId: null,
        subShiftId: 2,
        title: 'Clean counter',
        description: null,
        type: TaskType.DEDICATED,
        status: TaskStatus.PENDING,
        sortOrder: 0,
        dueAt: null,
        note: null,
        taskTemplate: null,
        masterShift: null,
        subShift: { id: 2, title: 'Morning', masterShiftId: 1 },
        completion: null,
        createdAt: new Date(),
        createdBy: 99,
        updatedAt: new Date(),
        updatedBy: 99,
      });
      (prisma.assignment as any).findFirst.mockResolvedValue({ id: 5 });
      (prisma.task as any).update.mockResolvedValue({});
      const completedAt = new Date();
      (prisma.taskCompletion as any) = { upsert: jest.fn() };
      (prisma.taskCompletion as any).upsert.mockResolvedValue({
        id: 1,
        taskId: 10,
        completedByEmployeeId: 7,
        task: { id: 10 },
        completedByEmployee: { id: 7 },
        completedAt,
        evidence: null,
        note: null,
        createdAt: completedAt,
        createdBy: 99,
        updatedAt: completedAt,
        updatedBy: 99,
      });

      const result = await service.complete(
        10,
        { completedByEmployeeId: 7 },
        99,
        employeeAbility,
        7,
      );

      expect(result.completedByEmployeeId).toBe(7);
      expect((prisma.task as any).update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { status: TaskStatus.COMPLETED, updatedBy: 99 },
      });
    });

    it('rejects completion by an employee not assigned to the sub shift', async () => {
      (prisma.task as any).findUnique.mockResolvedValue({
        id: 10,
        taskTemplateId: null,
        masterShiftId: null,
        subShiftId: 2,
        title: 'Clean counter',
        description: null,
        type: TaskType.DEDICATED,
        status: TaskStatus.PENDING,
        sortOrder: 0,
        dueAt: null,
        note: null,
        taskTemplate: null,
        masterShift: null,
        subShift: { id: 2, title: 'Morning', masterShiftId: 1 },
        completion: null,
        createdAt: new Date(),
        createdBy: 99,
        updatedAt: new Date(),
        updatedBy: 99,
      });
      (prisma.assignment as any).findFirst.mockResolvedValue(null);

      await expect(
        service.complete(
          10,
          { completedByEmployeeId: 7 },
          99,
          employeeAbility,
          7,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    describe('completing as someone else (B32)', () => {
      const dedicatedTask = {
        id: 10,
        taskTemplateId: null,
        masterShiftId: null,
        subShiftId: 2,
        title: 'Clean counter',
        description: null,
        type: TaskType.DEDICATED,
        status: TaskStatus.PENDING,
        sortOrder: 0,
        dueAt: null,
        note: null,
        taskTemplate: null,
        masterShift: null,
        subShift: { id: 2, title: 'Morning', masterShiftId: 1 },
        completion: null,
        createdAt: new Date(),
        createdBy: 99,
        updatedAt: new Date(),
        updatedBy: 99,
      };

      beforeEach(() => {
        (prisma.task as any).findUnique.mockResolvedValue(dedicatedTask);
        (prisma.assignment as any).findFirst.mockResolvedValue({ id: 5 });
        (prisma.task as any).update.mockResolvedValue({});
        (prisma.taskCompletion as any) = {
          upsert: jest.fn().mockResolvedValue({
            id: 1,
            taskId: 10,
            completedByEmployeeId: 8,
            completedAt: new Date(),
            evidence: null,
            note: null,
            createdAt: new Date(),
            createdBy: 99,
            updatedAt: new Date(),
            updatedBy: 99,
          }),
        };
      });

      it("403s an employee completing in a colleague's name", async () => {
        await expect(
          service.complete(
            10,
            { completedByEmployeeId: 8 },
            99,
            employeeAbility,
            7,
          ),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect((prisma.task as any).update).not.toHaveBeenCalled();
      });

      it('defaults to the caller when completedByEmployeeId is omitted', async () => {
        (prisma.user as any).findUnique.mockResolvedValue({
          id: 99,
          employee: { id: 7 },
        });
        await service.complete(10, {}, 99, employeeAbility, 7);
        expect((prisma.task as any).findFirst).not.toHaveBeenCalled();
        expect((prisma.taskCompletion as any).upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({ completedByEmployeeId: 7 }),
          }),
        );
      });

      it('treats an explicit own id like an omitted one', async () => {
        await service.complete(
          10,
          { completedByEmployeeId: 7 },
          99,
          employeeAbility,
          7,
        );
        expect((prisma.task as any).findFirst).not.toHaveBeenCalled();
        expect((prisma.taskCompletion as any).upsert).toHaveBeenCalled();
      });

      it('allows a caller who may update the task (Manager of its branch)', async () => {
        (prisma.task as any).findFirst.mockResolvedValue({ id: 10 });
        await service.complete(
          10,
          { completedByEmployeeId: 8 },
          99,
          managerOfBranch1Update,
          7,
        );
        expect((prisma.task as any).findFirst).toHaveBeenCalledWith({
          where: {
            id: 10,
            AND: [accessibleWhere(managerOfBranch1Update, 'update', 'tasks')],
          },
          select: { id: true },
        });
        expect((prisma.taskCompletion as any).upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({ completedByEmployeeId: 8 }),
          }),
        );
      });

      it('403s a manager when the task is outside their branches', async () => {
        (prisma.task as any).findFirst.mockResolvedValue(null);
        await expect(
          service.complete(
            10,
            { completedByEmployeeId: 8 },
            99,
            managerOfBranch1Update,
            7,
          ),
        ).rejects.toBeInstanceOf(ForbiddenException);
      });
    });
  });

  describe('remove', () => {
    it('deletes the task after confirming it exists', async () => {
      (prisma.task as any).findFirst.mockResolvedValue({
        id: 10,
        taskTemplateId: null,
        masterShiftId: null,
        subShiftId: 2,
        title: 'Clean counter',
        description: null,
        type: TaskType.DEDICATED,
        status: TaskStatus.PENDING,
        sortOrder: 0,
        dueAt: null,
        note: null,
        taskTemplate: null,
        masterShift: null,
        subShift: { id: 2, title: 'Morning', masterShiftId: 1 },
        completion: null,
        createdAt: new Date(),
        createdBy: 99,
        updatedAt: new Date(),
        updatedBy: 99,
      });

      const result = await service.remove(10, adminAbility);

      expect(result).toEqual({ message: 'Task deleted successfully' });
      expect((prisma.task as any).delete).toHaveBeenCalledWith({
        where: { id: 10 },
      });
    });
  });
  describe('managed-branch write scope', () => {
    const managerOfBranch1 = caslAbilityFactory.createForUser({
      permissions: ['create', 'read', 'update', 'delete'].map((action) => ({
        action,
        subject: 'tasks',
        condition: {
          OR: [
            { masterShift: { is: { branchId: { in: '$managedBranches' } } } },
            {
              subShift: {
                is: {
                  masterShift: { is: { branchId: { in: '$managedBranches' } } },
                },
              },
            },
          ],
        },
      })) as unknown as { action: string; subject: string }[],
      managedBranches: [1],
    });

    it('403s creating a shared task on a master shift of an unmanaged branch', async () => {
      (prisma.masterShift as any).findUnique.mockResolvedValue({
        id: 5,
        branchId: 2,
      });
      await expect(
        service.create(
          { masterShiftId: 5, title: 'Open', type: TaskType.SHARED_MANDATORY },
          1,
          managerOfBranch1,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect((prisma.task as any).create).not.toHaveBeenCalled();
    });

    it('403s creating a dedicated task on a sub shift of an unmanaged branch', async () => {
      (prisma.subShift as any).findUnique.mockResolvedValue({
        id: 6,
        masterShift: { branchId: 2 },
      });
      await expect(
        service.create(
          { subShiftId: 6, title: 'Clean', type: TaskType.DEDICATED },
          1,
          managerOfBranch1,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('404s updating or deleting a task outside scope', async () => {
      (prisma.task as any).findFirst.mockResolvedValue(null);
      await expect(
        service.update(1, { title: 'X' }, 1, managerOfBranch1),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.remove(1, managerOfBranch1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
