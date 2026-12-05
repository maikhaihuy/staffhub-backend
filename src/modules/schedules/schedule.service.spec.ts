/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  AvailabilityStatus,
  Prisma,
  ShiftStatus,
  SubShiftType,
  WorkSlotStatus,
} from '@prisma/client';
import { SchedulesService } from './schedule.service';
import { PrismaService } from '@modules/prisma/prisma.service';
import { MasterShiftsService } from '@modules/master-shifts/master-shift.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { CaslAbilityFactory } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { LoggerService } from '@common/logger/logger.service';

const factory = new CaslAbilityFactory({
  warn: jest.fn(),
} as unknown as LoggerService);
const managedBranch = { branchId: { in: '$managedBranches' } };
const viaSubShift = {
  subShift: { is: { masterShift: { is: managedBranch } } },
};
const managerOfNvl = factory.createForUser({
  managedBranches: [1],
  permissions: [
    { action: 'generate', subject: 'master-shifts', condition: managedBranch },
    { action: 'publish', subject: 'master-shifts', condition: managedBranch },
    { action: 'read', subject: 'assignments', condition: viaSubShift },
    { action: 'read', subject: 'availability', condition: viaSubShift },
  ],
});
const employee = factory.createForUser({
  employeeId: 5,
  permissions: [{ action: 'read', subject: 'master-shifts' }],
});
const admin = factory.createForUser({
  permissions: [{ action: 'manage', subject: 'all' }],
});

const NVL = 1;
const TAN_TAO = 2;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const WEEK = [
  '2026-12-07',
  '2026-12-08',
  '2026-12-09',
  '2026-12-10',
  '2026-12-11',
  '2026-12-12',
  '2026-12-13',
];
const template = {
  id: 9,
  branchId: NVL,
  name: 'Ngày',
  status: ShiftStatus.ACTIVE,
  subShiftTemplates: [],
  taskTemplates: [],
};

describe('SchedulesService', () => {
  let tx: {
    masterShift: { findMany: jest.Mock; updateMany: jest.Mock };
  };
  let prisma: {
    branch: { findUnique: jest.Mock };
    branchScheduleConfig: { findUnique: jest.Mock };
    masterShiftTemplate: { findUnique: jest.Mock; findMany: jest.Mock };
    masterShift: { findMany: jest.Mock };
    coverageRequirement: { findMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let masterShifts: { createDayFromTemplate: jest.Mock };
  let auditLogs: { record: jest.Mock };
  let service: SchedulesService;

  beforeEach(() => {
    tx = { masterShift: { findMany: jest.fn(), updateMany: jest.fn() } };
    prisma = {
      branch: { findUnique: jest.fn().mockResolvedValue({ id: NVL }) },
      branchScheduleConfig: { findUnique: jest.fn().mockResolvedValue(null) },
      masterShiftTemplate: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([template]),
      },
      masterShift: { findMany: jest.fn().mockResolvedValue([]) },
      coverageRequirement: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((callback: (client: unknown) => unknown) =>
        callback(tx),
      ),
    };
    masterShifts = { createDayFromTemplate: jest.fn() };
    auditLogs = { record: jest.fn() };
    service = new SchedulesService(
      prisma as unknown as PrismaService,
      masterShifts as unknown as MasterShiftsService,
      auditLogs as unknown as AuditLogsService,
    );
  });

  const createdDates = () =>
    masterShifts.createDayFromTemplate.mock.calls.map((call) =>
      (call[2] as Date).toISOString().slice(0, 10),
    );

  describe('openWeek', () => {
    it('creates Monday..Sunday from the only active template in one transaction', async () => {
      tx.masterShift.findMany.mockResolvedValue([]);

      await service.openWeek(
        { branchId: NVL, weekStart: '2026-12-07' },
        7,
        managerOfNvl,
      );

      expect(createdDates()).toEqual(WEEK);
      expect(masterShifts.createDayFromTemplate).toHaveBeenCalledWith(
        tx,
        template,
        day('2026-12-07'),
        7,
      );
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.$transaction.mock.calls[0][1]).toEqual({
        timeout: 20_000,
      });
      expect(prisma.masterShiftTemplate.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { branchId: NVL, status: ShiftStatus.ACTIVE },
        }),
      );
    });

    it('skips dates that already have any master shift', async () => {
      tx.masterShift.findMany.mockResolvedValue([
        { workDate: day('2026-12-09') },
      ]);
      await service.openWeek(
        { branchId: NVL, weekStart: '2026-12-07' },
        7,
        managerOfNvl,
      );
      expect(createdDates()).toEqual(WEEK.filter((d) => d !== '2026-12-09'));
    });

    it('creates nothing when the week is already open', async () => {
      tx.masterShift.findMany.mockResolvedValue(
        WEEK.map((d) => ({ workDate: day(d) })),
      );
      await service.openWeek(
        { branchId: NVL, weekStart: '2026-12-07' },
        7,
        managerOfNvl,
      );
      expect(masterShifts.createDayFromTemplate).not.toHaveBeenCalled();
    });

    it('400s a weekStart that is not a Monday', async () => {
      await expect(
        service.openWeek(
          { branchId: NVL, weekStart: '2026-12-08' },
          7,
          managerOfNvl,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('403s opening a week of an unmanaged branch', async () => {
      prisma.branch.findUnique.mockResolvedValue({ id: TAN_TAO });
      await expect(
        service.openWeek(
          { branchId: TAN_TAO, weekStart: '2026-12-07' },
          7,
          managerOfNvl,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('404s an unknown branch', async () => {
      prisma.branch.findUnique.mockResolvedValue(null);
      await expect(
        service.openWeek({ branchId: 99, weekStart: '2026-12-07' }, 7, admin),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it.each([
      ['no active template', []],
      ['two active templates', [template, { ...template, id: 10 }]],
    ])('400s with %s and no template id', async (_label, templates) => {
      prisma.masterShiftTemplate.findMany.mockResolvedValue(templates);
      await expect(
        service.openWeek(
          { branchId: NVL, weekStart: '2026-12-07' },
          7,
          managerOfNvl,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('uses an explicit template of the branch', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValue(template);
      tx.masterShift.findMany.mockResolvedValue([]);
      await service.openWeek(
        { branchId: NVL, weekStart: '2026-12-07', masterShiftTemplateId: 9 },
        7,
        managerOfNvl,
      );
      expect(prisma.masterShiftTemplate.findMany).not.toHaveBeenCalled();
      expect(masterShifts.createDayFromTemplate).toHaveBeenCalledTimes(7);
    });

    it('400s an explicit template of another branch and 404s a missing one', async () => {
      prisma.masterShiftTemplate.findUnique.mockResolvedValueOnce({
        ...template,
        branchId: TAN_TAO,
      });
      await expect(
        service.openWeek(
          { branchId: NVL, weekStart: '2026-12-07', masterShiftTemplateId: 9 },
          7,
          managerOfNvl,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      prisma.masterShiftTemplate.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.openWeek(
          { branchId: NVL, weekStart: '2026-12-07', masterShiftTemplateId: 9 },
          7,
          managerOfNvl,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('maps a concurrent open (unique conflict) to 409', async () => {
      tx.masterShift.findMany.mockResolvedValue([]);
      masterShifts.createDayFromTemplate.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      await expect(
        service.openWeek(
          { branchId: NVL, weekStart: '2026-12-07' },
          7,
          managerOfNvl,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('getWeek', () => {
    const employeeRef = (id: number, fullName: string) => ({ id, fullName });
    const shiftRow = {
      id: 31,
      branchId: NVL,
      workDate: day('2026-12-07'),
      title: 'Ngày',
      startTime: new Date('2026-12-07T08:00:00.000Z'),
      endTime: new Date('2026-12-07T21:30:00.000Z'),
      note: null,
      publishedAt: null,
      isClosed: false,
      subShifts: [
        {
          id: 41,
          title: 'Sáng',
          type: SubShiftType.MAIN,
          startTime: new Date('2026-12-07T08:00:00.000Z'),
          endTime: new Date('2026-12-07T12:00:00.000Z'),
          requiredHeadcount: 2,
          maxAssignments: 3,
          isClosed: true,
          note: null,
          assignments: [
            {
              id: 51,
              employeeId: 6,
              employee: employeeRef(6, 'Bình'),
              availabilityId: null,
              status: WorkSlotStatus.SCHEDULED,
              plannedStartTime: null,
              plannedEndTime: null,
              note: null,
            },
            {
              id: 52,
              employeeId: 5,
              employee: employeeRef(5, 'An'),
              availabilityId: 61,
              status: WorkSlotStatus.SCHEDULED,
              plannedStartTime: new Date('2026-12-07T10:00:00.000Z'),
              plannedEndTime: new Date('2026-12-07T12:00:00.000Z'),
              note: null,
            },
          ],
          availabilities: [
            {
              id: 61,
              employeeId: 5,
              employee: employeeRef(5, 'An'),
              startTime: new Date('2026-12-07T10:00:00.000Z'),
              endTime: new Date('2026-12-07T12:00:00.000Z'),
              status: AvailabilityStatus.ASSIGNED,
              note: null,
            },
          ],
        },
      ],
    };

    afterEach(() => jest.useRealTimers());

    it('returns the week payload with flags, sorted names and scoped nested reads', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-05T15:00:00Z') }); // Sat 22:00 shop time
      prisma.masterShift.findMany.mockResolvedValue([shiftRow]);

      const week = await service.getWeek('2026-12-07', NVL, managerOfNvl);

      expect(week).toMatchObject({
        branchId: NVL,
        weekStart: day('2026-12-07'),
        weekEnd: day('2026-12-13'),
        registrationDeadline: new Date('2026-12-06T00:00:00.000Z'),
        registrationClosed: false,
      });
      expect(week.days).toHaveLength(1);
      expect(week.days[0]).toMatchObject({ id: 31, publishedAt: null });
      const khung = week.days[0].subShifts[0];
      expect(khung.isClosed).toBe(true);
      expect(khung.assignments.map((a) => a.employeeName)).toEqual([
        'An',
        'Bình',
      ]);
      expect(khung.assignments[0]).toMatchObject({
        plannedStartTime: new Date('2026-12-07T10:00:00.000Z'),
        plannedEndTime: new Date('2026-12-07T12:00:00.000Z'),
      });
      expect(khung.assignments[1]).toMatchObject({
        plannedStartTime: null,
        plannedEndTime: null,
      });
      expect(khung.availabilities[0]).toMatchObject({
        employeeName: 'An',
        startTime: new Date('2026-12-07T10:00:00.000Z'),
      });

      const query = prisma.masterShift.findMany.mock.calls[0][0];
      expect(query.where).toEqual({
        branchId: NVL,
        workDate: { gte: day('2026-12-07'), lte: day('2026-12-13') },
      });
      expect(query.orderBy).toEqual([
        { workDate: 'asc' },
        { startTime: 'asc' },
      ]);
      expect(query.include.subShifts.include.assignments.where).toEqual(
        accessibleWhere(managerOfNvl, 'read', 'assignments'),
      );
      expect(query.include.subShifts.include.availabilities.where).toEqual(
        accessibleWhere(managerOfNvl, 'read', 'availability'),
      );
    });

    it('reports registration closed after the deadline, honouring the branch config', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-05T06:00:00Z') }); // Sat 13:00 shop time
      prisma.branchScheduleConfig.findUnique.mockResolvedValue({
        availabilityCloseHoursBefore: 36,
      });
      const week = await service.getWeek('2026-12-07', NVL, managerOfNvl);
      expect(week.registrationDeadline).toEqual(
        new Date('2026-12-05T12:00:00.000Z'),
      );
      expect(week.registrationClosed).toBe(true);
    });

    it('returns no days for a week never opened', async () => {
      const week = await service.getWeek('2026-12-07', NVL, managerOfNvl);
      expect(week.days).toEqual([]);
    });

    it('403s an employee and a manager of another branch', async () => {
      await expect(
        service.getWeek('2026-12-07', NVL, employee),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.getWeek('2026-12-07', TAN_TAO, managerOfNvl),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('publishWeek', () => {
    it('stamps only unpublished days and writes one audit row', async () => {
      tx.masterShift.findMany.mockResolvedValueOnce([
        { id: 1, publishedAt: new Date('2026-12-06T03:00:00Z') },
        { id: 2, publishedAt: null },
        { id: 3, publishedAt: null },
      ]);
      tx.masterShift.findMany.mockResolvedValueOnce([{ id: 2 }, { id: 3 }]);

      await service.publishWeek('2026-12-07', NVL, 7, managerOfNvl);

      const update = tx.masterShift.updateMany.mock.calls[0][0];
      expect(update.where).toEqual({ id: { in: [2, 3] }, publishedAt: null });
      expect(update.data.publishedAt).toBeInstanceOf(Date);
      expect(update.data.updatedBy).toBe(7);
      expect(auditLogs.record).toHaveBeenCalledTimes(1);
      expect(auditLogs.record).toHaveBeenCalledWith(
        {
          actorId: 7,
          action: 'publish',
          subject: 'schedule-weeks',
          entityId: NVL,
          after: {
            weekStart: '2026-12-07',
            masterShiftIds: [2, 3],
            publishedAt: update.data.publishedAt.toISOString(),
          },
        },
        tx,
      );
    });

    it('audits only the days this call stamped when a concurrent publish won some', async () => {
      tx.masterShift.findMany.mockResolvedValueOnce([
        { id: 2, publishedAt: null },
        { id: 3, publishedAt: null },
      ]);
      tx.masterShift.findMany.mockResolvedValueOnce([{ id: 3 }]);
      await service.publishWeek('2026-12-07', NVL, 7, managerOfNvl);
      expect(auditLogs.record.mock.calls[0][0].after.masterShiftIds).toEqual([
        3,
      ]);

      auditLogs.record.mockClear();
      tx.masterShift.findMany.mockResolvedValueOnce([
        { id: 2, publishedAt: null },
      ]);
      tx.masterShift.findMany.mockResolvedValueOnce([]);
      await service.publishWeek('2026-12-07', NVL, 7, managerOfNvl);
      expect(auditLogs.record).not.toHaveBeenCalled();
    });

    it('does nothing and audits nothing when every day is published', async () => {
      tx.masterShift.findMany.mockResolvedValue([
        { id: 1, publishedAt: new Date() },
      ]);
      await service.publishWeek('2026-12-07', NVL, 7, managerOfNvl);
      expect(tx.masterShift.updateMany).not.toHaveBeenCalled();
      expect(auditLogs.record).not.toHaveBeenCalled();
    });

    it('404s a week that was never opened', async () => {
      tx.masterShift.findMany.mockResolvedValue([]);
      await expect(
        service.publishWeek('2026-12-07', NVL, 7, managerOfNvl),
      ).rejects.toThrow(new NotFoundException('Tuần này chưa được mở'));
    });

    it('403s publishing another branch week', async () => {
      await expect(
        service.publishWeek('2026-12-07', TAN_TAO, 7, managerOfNvl),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
  describe('validateWeek', () => {
    const facts = (id: number, fullName: string, extra = {}) => ({
      id,
      fullName,
      probationStartDate: null,
      officialStartDate: null,
      terminationDate: null,
      ...extra,
    });
    const sang = (overrides = {}) => ({
      id: 41,
      title: 'Sáng',
      startTime: new Date('2026-12-07T08:00:00.000Z'),
      endTime: new Date('2026-12-07T12:00:00.000Z'),
      requiredHeadcount: 2,
      maxAssignments: null,
      isClosed: false,
      assignments: [
        {
          plannedStartTime: null,
          plannedEndTime: null,
          employee: facts(5, 'An'),
        },
      ],
      availabilities: [],
      ...overrides,
    });
    const shift = (overrides = {}) => ({
      id: 31,
      branchId: NVL,
      workDate: day('2026-12-07'),
      title: 'Ngày',
      isClosed: false,
      subShifts: [sang()],
      ...overrides,
    });

    it('returns [] for a week never opened', async () => {
      await expect(
        service.validateWeek('2026-12-07', NVL, managerOfNvl),
      ).resolves.toEqual([]);
    });

    it('maps the loaded week into warnings', async () => {
      prisma.masterShift.findMany.mockResolvedValue([shift()]);

      const warnings = await service.validateWeek(
        '2026-12-07',
        NVL,
        managerOfNvl,
      );

      expect(warnings.map((w) => w.code)).toEqual([
        'NOT_REGISTERED',
        'UNDER_HEADCOUNT',
      ]);
      expect(warnings[0]).toMatchObject({
        date: '2026-12-07',
        subShiftId: 41,
        employeeId: 5,
        message: 'Chưa đăng ký: An – Sáng T2 07/12',
      });
      const query = prisma.masterShift.findMany.mock.calls[0][0];
      expect(query.where).toEqual({
        branchId: NVL,
        workDate: { gte: day('2026-12-07'), lte: day('2026-12-13') },
      });
      expect(query.include.subShifts.include.assignments.where).toEqual(
        accessibleWhere(managerOfNvl, 'read', 'assignments'),
      );
      expect(query.include.subShifts.include.availabilities.where).toEqual({
        AND: [
          accessibleWhere(managerOfNvl, 'read', 'availability'),
          { status: { not: AvailabilityStatus.CANCELLED } },
        ],
      });
      expect(prisma.coverageRequirement.findMany).toHaveBeenCalledWith({
        where: { branchId: NVL },
      });
    });

    it('passes coverage rows, maxKhungPerDay and employee dates through', async () => {
      prisma.branchScheduleConfig.findUnique.mockResolvedValue({
        maxKhungPerDay: 1,
      });
      prisma.coverageRequirement.findMany.mockResolvedValue([
        {
          id: 1,
          branchId: NVL,
          daysOfWeek: [1],
          startTime: new Date('1970-01-01T10:00:00.000Z'),
          endTime: new Date('1970-01-01T12:00:00.000Z'),
          minHeadcount: 3,
        },
      ]);
      const registered = [
        { employeeId: 5, startTime: null, endTime: null },
        { employeeId: 6, startTime: null, endTime: null },
      ];
      const both = [
        {
          plannedStartTime: null,
          plannedEndTime: null,
          employee: facts(5, 'An'),
        },
        {
          plannedStartTime: null,
          plannedEndTime: null,
          employee: facts(6, 'Em', { terminationDate: day('2026-12-07') }),
        },
      ];
      prisma.masterShift.findMany.mockResolvedValue([
        shift({
          subShifts: [
            sang({ assignments: both, availabilities: registered }),
            sang({
              id: 42,
              title: 'Trưa',
              startTime: new Date('2026-12-07T12:00:00.000Z'),
              endTime: new Date('2026-12-07T16:00:00.000Z'),
              assignments: both,
              availabilities: registered,
            }),
          ],
        }),
      ]);

      const codes = (
        await service.validateWeek('2026-12-07', NVL, managerOfNvl)
      ).map((w) => `${w.code} ${w.employeeId ?? ''}`);

      // Em (terminated) is not counted: each khung has 1/2, coverage 1/3.
      expect(codes).toEqual([
        'MAX_KHUNG_PER_DAY 5',
        'MAX_KHUNG_PER_DAY 6',
        'TERMINATED 6',
        'UNDER_HEADCOUNT ',
        'UNDER_COVERAGE ',
        'TERMINATED 6',
        'UNDER_HEADCOUNT ',
      ]);
    });

    it('merges master shifts of the same date; a closed master shift closes its khung', async () => {
      prisma.branchScheduleConfig.findUnique.mockResolvedValue({
        maxKhungPerDay: 1,
      });
      const registeredAn = [{ employeeId: 5, startTime: null, endTime: null }];
      prisma.masterShift.findMany.mockResolvedValue([
        shift({
          subShifts: [
            sang({ requiredHeadcount: 1, availabilities: registeredAn }),
          ],
        }),
        shift({
          id: 32,
          title: 'Thêm',
          subShifts: [
            sang({ id: 43, title: 'Tối', availabilities: registeredAn }),
          ],
        }),
        shift({
          id: 33,
          title: 'Đóng',
          isClosed: true,
          subShifts: [sang({ id: 44, title: 'Khuya' })],
        }),
      ]);

      const warnings = await service.validateWeek(
        '2026-12-07',
        NVL,
        managerOfNvl,
      );

      // An holds two khung across two master shifts of the same date; the
      // closed master shift's khung produces nothing.
      expect(warnings.map((w) => `${w.code} ${w.subShiftId ?? ''}`)).toEqual([
        'MAX_KHUNG_PER_DAY ',
        'UNDER_HEADCOUNT 43',
      ]);
    });

    it('400s a weekStart that is not a Monday and 404s an unknown branch', async () => {
      await expect(
        service.validateWeek('2026-12-08', NVL, managerOfNvl),
      ).rejects.toBeInstanceOf(BadRequestException);
      prisma.branch.findUnique.mockResolvedValue(null);
      await expect(
        service.validateWeek('2026-12-07', 99, admin),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('403s an employee and a manager of another branch', async () => {
      await expect(
        service.validateWeek('2026-12-07', NVL, employee),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.validateWeek('2026-12-07', TAN_TAO, managerOfNvl),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.masterShift.findMany).not.toHaveBeenCalled();
    });
  });
});
