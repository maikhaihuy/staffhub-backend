/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  AttendanceAction,
  AvailabilityStatus,
  TaskStatus,
  TaskType,
  WorkSlotStatus,
} from '@prisma/client';
import { AssignmentsService } from './assignment.service';
import { PrismaService } from '../prisma/prisma.service';
import { CaslAbilityFactory } from '@modules/casl/casl-ability.factory';
import { LoggerService } from '@common/logger/logger.service';

describe('AssignmentsService', () => {
  let prisma: Partial<PrismaService>;
  let service: AssignmentsService;
  let auditLogsService: { record: jest.Mock };
  const caslAbilityFactory = new CaslAbilityFactory({
    warn: jest.fn(),
  } as unknown as LoggerService);
  const adminAbility = caslAbilityFactory.createForUser({
    permissions: [{ action: 'manage', subject: 'all' }],
  });
  const managedBranch = {
    subShift: {
      is: { masterShift: { is: { branchId: { in: '$managedBranches' } } } },
    },
  };
  const managerOfBranch1 = caslAbilityFactory.createForUser({
    permissions: ['create', 'read', 'update', 'delete'].map((action) => ({
      action,
      subject: 'assignments',
      condition: managedBranch,
    })),
    managedBranches: [1],
  });
  const unscopedCheckOutAbility = caslAbilityFactory.createForUser({
    permissions: [{ action: 'check-out', subject: 'assignments' }],
  });
  const scopedCheckOutAbility = (employeeId: number) =>
    caslAbilityFactory.createForUser({
      employeeId,
      permissions: [
        {
          action: 'check-out',
          subject: 'assignments',
          condition: { employeeId: '$self' },
        },
      ],
    });

  beforeEach(() => {
    prisma = {
      employee: { findUnique: jest.fn() } as any,
      subShift: { findUnique: jest.fn() } as any,
      availability: { findUnique: jest.fn(), update: jest.fn() } as any,
      assignment: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      } as any,
      attendanceHistory: { create: jest.fn() } as any,
      task: { findMany: jest.fn() } as any,
      $transaction: jest.fn((callback: (prism: unknown) => unknown) =>
        callback(prisma),
      ),
    };
    auditLogsService = { record: jest.fn() };
    service = new AssignmentsService(
      prisma as PrismaService,
      auditLogsService as any,
    );
  });

  it('creates an assignment and marks linked availability as assigned', async () => {
    (prisma.employee as any).findUnique.mockResolvedValue({ id: 1 });

    (prisma.subShift as any).findUnique.mockResolvedValue({
      id: 2,
      masterShift: { branchId: 1 },
    });

    (prisma.availability as any).findUnique.mockResolvedValue({
      id: 3,
      employeeId: 1,
      subShiftId: 2,
    });

    (prisma.assignment as any).create.mockResolvedValue({ id: 10 });

    await expect(
      service.create(
        { employeeId: 1, subShiftId: 2, availabilityId: 3 },
        99,
        adminAbility,
      ),
    ).resolves.toEqual({ id: 10 });

    expect((prisma.assignment as any).create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          employeeId: 1,
          subShiftId: 2,
          availabilityId: 3,
          status: WorkSlotStatus.SCHEDULED,
        }),
      }),
    );

    expect((prisma.availability as any).update).toHaveBeenCalledWith({
      where: { id: 3 },
      data: { status: AvailabilityStatus.ASSIGNED, updatedBy: 99 },
    });
    expect(auditLogsService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 99,
        action: 'create',
        subject: 'assignments',
        entityId: 10,
      }),
      prisma,
    );
    expect(auditLogsService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'update',
        subject: 'availability',
        entityId: 3,
      }),
      prisma,
    );
  });

  it('blocks checkout while mandatory or dedicated tasks are pending', async () => {
    (prisma.assignment as any).findFirst.mockResolvedValue({
      id: 10,
      subShiftId: 2,
      status: WorkSlotStatus.IN_PROGRESS,
      actualStartTime: new Date('2026-05-30T08:00:00.000Z'),
      note: null,
    });

    (prisma.subShift as any).findUnique.mockResolvedValue({ masterShiftId: 1 });

    (prisma.task as any).findMany.mockResolvedValue([
      {
        id: 100,
        title: 'Open shop',
        type: TaskType.SHARED_MANDATORY,
        status: TaskStatus.PENDING,
      },
      {
        id: 101,
        title: 'Clean counter',
        type: TaskType.DEDICATED,
        status: TaskStatus.PENDING,
      },
    ]);

    await expect(
      service.checkOut(10, {}, 99, unscopedCheckOutAbility),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect((prisma.assignment as any).update).not.toHaveBeenCalled();
  });

  it('allows checkout with pending optional tasks and records warnings', async () => {
    const assignment = {
      id: 10,
      subShiftId: 2,
      status: WorkSlotStatus.IN_PROGRESS,
      actualStartTime: new Date('2026-05-30T08:00:00.000Z'),
      note: null,
    };

    (prisma.assignment as any).findFirst.mockResolvedValue(assignment);

    (prisma.subShift as any).findUnique.mockResolvedValue({ masterShiftId: 1 });

    (prisma.task as any).findMany.mockResolvedValue([
      {
        id: 100,
        title: 'Refill cups',
        type: TaskType.SHARED_OPTIONAL,
        status: TaskStatus.PENDING,
      },
    ]);

    (prisma.assignment as any).update.mockResolvedValue({
      ...assignment,
      status: WorkSlotStatus.COMPLETED,
    });

    const result = await service.checkOut(
      10,
      { actualEndTime: '2026-05-30T10:00:00.000Z' },
      99,
      unscopedCheckOutAbility,
    );

    expect(result.warnings).toEqual([
      { id: 100, title: 'Refill cups', type: TaskType.SHARED_OPTIONAL },
    ]);

    expect((prisma.attendanceHistory as any).create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        assignmentId: 10,
        action: AttendanceAction.CHECK_OUT,
        detail: expect.objectContaining({
          warnings: result.warnings,
        }),
      }),
    });
  });

  it('404s (not 403) when a self-scoped caller checks out an assignment that is not their own', async () => {
    (prisma.assignment as any).findFirst.mockResolvedValue({
      id: 10,
      employeeId: 999,
      subShiftId: 2,
      status: WorkSlotStatus.IN_PROGRESS,
      actualStartTime: new Date('2026-05-30T08:00:00.000Z'),
      note: null,
    });

    await expect(
      service.checkOut(
        10,
        { actualEndTime: '2026-05-30T10:00:00.000Z' },
        99,
        scopedCheckOutAbility(42),
      ),
    ).rejects.toMatchObject({ status: 404 });

    expect((prisma.assignment as any).update).not.toHaveBeenCalled();
  });

  it('allows a self-scoped caller to check out their own assignment', async () => {
    const assignment = {
      id: 10,
      employeeId: 42,
      subShiftId: 2,
      status: WorkSlotStatus.IN_PROGRESS,
      actualStartTime: new Date('2026-05-30T08:00:00.000Z'),
      note: null,
    };
    (prisma.assignment as any).findFirst.mockResolvedValue(assignment);
    (prisma.subShift as any).findUnique.mockResolvedValue({ masterShiftId: 1 });
    (prisma.task as any).findMany.mockResolvedValue([]);
    (prisma.assignment as any).update.mockResolvedValue({
      ...assignment,
      status: WorkSlotStatus.COMPLETED,
    });

    await expect(
      service.checkOut(
        10,
        { actualEndTime: '2026-05-30T10:00:00.000Z' },
        99,
        scopedCheckOutAbility(42),
      ),
    ).resolves.toBeDefined();
  });
  describe('managed-branch write scope', () => {
    it('403s assigning on a sub shift of an unmanaged branch', async () => {
      (prisma.employee as any).findUnique.mockResolvedValue({ id: 1 });
      (prisma.subShift as any).findUnique.mockResolvedValue({
        id: 2,
        masterShift: { branchId: 2 },
      });
      await expect(
        service.create({ employeeId: 1, subShiftId: 2 }, 99, managerOfBranch1),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect((prisma.assignment as any).create).not.toHaveBeenCalled();
    });

    it('allows assigning on a managed-branch sub shift', async () => {
      (prisma.employee as any).findUnique.mockResolvedValue({ id: 1 });
      (prisma.subShift as any).findUnique.mockResolvedValue({
        id: 2,
        masterShift: { branchId: 1 },
      });
      (prisma.assignment as any).create.mockResolvedValue({ id: 11 });
      await service.create(
        { employeeId: 1, subShiftId: 2 },
        99,
        managerOfBranch1,
      );
      expect((prisma.assignment as any).create).toHaveBeenCalled();
    });

    it('404s updating or deleting an assignment outside scope', async () => {
      (prisma.assignment as any).findFirst.mockResolvedValue(null);
      await expect(
        service.update(5, { note: 'x' }, 99, managerOfBranch1),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.remove(5, 99, managerOfBranch1),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect((prisma.assignment as any).delete).not.toHaveBeenCalled();
      expect(auditLogsService.record).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('resets the linked registration to REGISTERED in the same transaction', async () => {
      (prisma.assignment as any).findFirst.mockResolvedValue({
        id: 5,
        availabilityId: 8,
      });
      await service.remove(5, 99, adminAbility);
      expect(prisma.$transaction).toHaveBeenCalled();
      expect((prisma.assignment as any).delete).toHaveBeenCalledWith({
        where: { id: 5 },
      });
      expect((prisma.availability as any).update).toHaveBeenCalledWith({
        where: { id: 8 },
        data: { status: AvailabilityStatus.REGISTERED, updatedBy: 99 },
      });
      // Both audit rows are written with the transaction client.
      expect(auditLogsService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'delete', entityId: 5 }),
        prisma,
      );
      expect(auditLogsService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'update',
          subject: 'availability',
          entityId: 8,
        }),
        prisma,
      );
    });

    it('touches no registration when the assignment has none', async () => {
      (prisma.assignment as any).findFirst.mockResolvedValue({
        id: 5,
        availabilityId: null,
      });
      await service.remove(5, 99, adminAbility);
      expect((prisma.assignment as any).delete).toHaveBeenCalled();
      expect((prisma.availability as any).update).not.toHaveBeenCalled();
    });
  });

  describe('closed khung (Nghỉ / Đóng cửa)', () => {
    const closedMessage = 'Khung đã nghỉ hoặc ngày đóng cửa, không thể phân ca';
    const khung = (isClosed: boolean, dayClosed: boolean) => ({
      id: 2,
      isClosed,
      masterShift: { branchId: 1, isClosed: dayClosed },
    });

    it.each([
      ['a closed khung', true, false],
      ['a khung of a closed day', false, true],
    ])('409s creating on %s', async (_label, isClosed, dayClosed) => {
      (prisma.employee as any).findUnique.mockResolvedValue({ id: 1 });
      (prisma.subShift as any).findUnique.mockResolvedValue(
        khung(isClosed, dayClosed),
      );
      await expect(
        service.create({ employeeId: 1, subShiftId: 2 }, 99, adminAbility),
      ).rejects.toThrow(new ConflictException(closedMessage));
      expect((prisma.assignment as any).create).not.toHaveBeenCalled();
    });

    it('403s (scope) before revealing that another branch khung is closed', async () => {
      (prisma.employee as any).findUnique.mockResolvedValue({ id: 1 });
      (prisma.subShift as any).findUnique.mockResolvedValue({
        id: 2,
        isClosed: true,
        masterShift: { branchId: 2, isClosed: false },
      });
      await expect(
        service.create({ employeeId: 1, subShiftId: 2 }, 99, managerOfBranch1),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('409s moving an assignment into a closed khung', async () => {
      (prisma.assignment as any).findFirst.mockResolvedValue({
        id: 10,
        employeeId: 1,
        subShiftId: 1,
        availabilityId: null,
      });
      (prisma.employee as any).findUnique.mockResolvedValue({ id: 1 });
      (prisma.subShift as any).findUnique.mockResolvedValue(khung(true, false));
      await expect(
        service.update(10, { subShiftId: 2 }, 99, adminAbility),
      ).rejects.toThrow(new ConflictException(closedMessage));
      expect((prisma.assignment as any).update).not.toHaveBeenCalled();
    });

    it('still allows editing an assignment that stays on its khung', async () => {
      (prisma.assignment as any).findFirst.mockResolvedValue({
        id: 10,
        employeeId: 1,
        subShiftId: 2,
        availabilityId: null,
      });
      (prisma.employee as any).findUnique.mockResolvedValue({ id: 1 });
      (prisma.subShift as any).findUnique.mockResolvedValue(khung(true, false));
      (prisma.assignment as any).update.mockResolvedValue({ id: 10 });
      await expect(
        service.update(10, { note: 'đổi ghi chú' }, 99, adminAbility),
      ).resolves.toEqual({ id: 10 });
    });
  });
  describe('planned window', () => {
    const t = (hhmm: string, date = '2026-12-07') =>
      new Date(`${date}T${hhmm}:00.000Z`);
    const sang = {
      id: 2,
      startTime: t('08:00'),
      endTime: t('12:00'),
      isClosed: false,
      masterShift: { branchId: 1, isClosed: false },
    };
    const trua = { ...sang, id: 4, startTime: t('12:00'), endTime: t('16:00') };
    const createdData = () =>
      (prisma.assignment as any).create.mock.calls[0][0].data;
    const updatedData = () =>
      (prisma.assignment as any).update.mock.calls[0][0].data;

    beforeEach(() => {
      (prisma.employee as any).findUnique.mockResolvedValue({ id: 1 });
      (prisma.subShift as any).findUnique.mockResolvedValue(sang);
      (prisma.assignment as any).create.mockImplementation(
        ({ data }: { data: object }) => ({ id: 10, ...data }),
      );
      (prisma.assignment as any).update.mockImplementation(
        ({ data }: { data: object }) => ({ id: 10, ...data }),
      );
    });

    it('stores a window inside the khung and returns it', async () => {
      const result = await service.create(
        {
          employeeId: 1,
          subShiftId: 2,
          plannedStartTime: '2026-12-07T10:00:00.000Z',
          plannedEndTime: '2026-12-07T12:00:00.000Z',
        },
        99,
        adminAbility,
      );
      expect(createdData()).toMatchObject({
        plannedStartTime: t('10:00'),
        plannedEndTime: t('12:00'),
      });
      expect(result).toMatchObject({
        plannedStartTime: t('10:00'),
        plannedEndTime: t('12:00'),
      });
    });

    it('defaults to the whole khung (null/null)', async () => {
      await service.create({ employeeId: 1, subShiftId: 2 }, 99, adminAbility);
      expect(createdData()).toMatchObject({
        plannedStartTime: null,
        plannedEndTime: null,
      });
    });

    it.each([
      [
        'outside the khung',
        '07:00',
        '12:00',
        'Giờ dự kiến phải nằm trong khung',
      ],
      [
        'start not before end',
        '11:00',
        '10:00',
        'Giờ bắt đầu dự kiến phải trước giờ kết thúc',
      ],
      [
        'only one bound',
        '10:00',
        null,
        'Cần nhập cả giờ bắt đầu và giờ kết thúc dự kiến',
      ],
    ])('400s a window %s', async (_label, start, end, message) => {
      await expect(
        service.create(
          {
            employeeId: 1,
            subShiftId: 2,
            plannedStartTime: `2026-12-07T${start}:00.000Z`,
            ...(end ? { plannedEndTime: `2026-12-07T${end}:00.000Z` } : {}),
          },
          99,
          adminAbility,
        ),
      ).rejects.toThrow(new BadRequestException(message));
      expect((prisma.assignment as any).create).not.toHaveBeenCalled();
    });

    describe('from an availability', () => {
      beforeEach(() => {
        (prisma.availability as any).findUnique.mockResolvedValue({
          id: 3,
          employeeId: 1,
          subShiftId: 2,
          startTime: t('10:00'),
          endTime: t('12:00'),
        });
      });

      it('copies the registered window when the body has none', async () => {
        await service.create(
          { employeeId: 1, subShiftId: 2, availabilityId: 3 },
          99,
          adminAbility,
        );
        expect(createdData()).toMatchObject({
          plannedStartTime: t('10:00'),
          plannedEndTime: t('12:00'),
        });
      });

      it('falls back to the whole khung when the registered window no longer fits', async () => {
        (prisma.availability as any).findUnique.mockResolvedValue({
          id: 3,
          employeeId: 1,
          subShiftId: 2,
          startTime: t('07:00'),
          endTime: t('09:00'),
        });
        await service.create(
          { employeeId: 1, subShiftId: 2, availabilityId: 3 },
          99,
          adminAbility,
        );
        expect(createdData()).toMatchObject({
          plannedStartTime: null,
          plannedEndTime: null,
        });
      });

      it('lets the body override the registered window', async () => {
        await service.create(
          {
            employeeId: 1,
            subShiftId: 2,
            availabilityId: 3,
            plannedStartTime: '2026-12-07T09:00:00.000Z',
            plannedEndTime: '2026-12-07T12:00:00.000Z',
          },
          99,
          adminAbility,
        );
        expect(createdData()).toMatchObject({
          plannedStartTime: t('09:00'),
          plannedEndTime: t('12:00'),
        });
      });
    });

    describe('update', () => {
      const existing = {
        id: 10,
        employeeId: 1,
        subShiftId: 2,
        availabilityId: null,
        plannedStartTime: t('10:00'),
        plannedEndTime: t('12:00'),
      };
      beforeEach(() => {
        (prisma.assignment as any).findFirst.mockResolvedValue(existing);
      });

      it('clears the window with null/null', async () => {
        await service.update(
          10,
          { plannedStartTime: null, plannedEndTime: null },
          99,
          adminAbility,
        );
        expect(updatedData()).toMatchObject({
          plannedStartTime: null,
          plannedEndTime: null,
        });
      });

      it('400s a lone null bound instead of clearing', async () => {
        await expect(
          service.update(10, { plannedStartTime: null }, 99, adminAbility),
        ).rejects.toThrow(
          new BadRequestException(
            'Cần nhập cả giờ bắt đầu và giờ kết thúc dự kiến',
          ),
        );
        expect((prisma.assignment as any).update).not.toHaveBeenCalled();
      });

      it('keeps the window when other fields change', async () => {
        await service.update(10, { note: 'x' }, 99, adminAbility);
        expect(updatedData()).toMatchObject({
          note: 'x',
          plannedStartTime: t('10:00'),
          plannedEndTime: t('12:00'),
        });
      });

      it('does not re-validate a stored window on an unrelated edit', async () => {
        // the khung was narrowed to 11:00–12:00 after the 10:00–12:00 window was set
        (prisma.subShift as any).findUnique.mockResolvedValue({
          ...sang,
          startTime: t('11:00'),
        });
        await service.update(10, { note: 'x' }, 99, adminAbility);
        expect(updatedData()).toMatchObject({
          note: 'x',
          plannedStartTime: t('10:00'),
          plannedEndTime: t('12:00'),
        });
      });

      it('clears the window when moving to another khung without times', async () => {
        (prisma.subShift as any).findUnique.mockResolvedValue(trua);
        await service.update(10, { subShiftId: 4 }, 99, adminAbility);
        expect(updatedData()).toMatchObject({
          subShiftId: 4,
          plannedStartTime: null,
          plannedEndTime: null,
        });
      });

      it('validates new times against the new khung', async () => {
        (prisma.subShift as any).findUnique.mockResolvedValue(trua);
        await expect(
          service.update(
            10,
            {
              subShiftId: 4,
              plannedStartTime: '2026-12-07T10:00:00.000Z',
              plannedEndTime: '2026-12-07T12:00:00.000Z',
            },
            99,
            adminAbility,
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
        await service.update(
          10,
          {
            subShiftId: 4,
            plannedStartTime: '2026-12-07T14:00:00.000Z',
            plannedEndTime: '2026-12-07T16:00:00.000Z',
          },
          99,
          adminAbility,
        );
        expect(updatedData()).toMatchObject({
          plannedStartTime: t('14:00'),
          plannedEndTime: t('16:00'),
        });
      });
    });
  });
});
