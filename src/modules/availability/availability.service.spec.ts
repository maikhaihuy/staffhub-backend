/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AvailabilityService } from './availability.service';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CaslAbilityFactory } from '@modules/casl/casl-ability.factory';
import { LoggerService } from '@common/logger/logger.service';
import { AvailabilityStatus } from '@prisma/client';
import { EMPLOYEE_PUBLISHED_ASSIGNMENTS_CONDITION } from '@modules/casl/seeded-conditions';
import { AuthenticatedUserDto } from '@modules/auth/dto/authenticated-user.dto';

/** Sat 05/12/2026 22:00 shop time: week 07/12 is still open (deadline Sun 00:00). */
const BEFORE_DEADLINE = new Date('2026-12-05T15:00:00Z');
/** Sun 06/12/2026 08:00 shop time: week 07/12 is closed for registration. */
const AFTER_DEADLINE = new Date('2026-12-06T01:00:00Z');

const caller = (
  userId: number,
  employeeId: number | undefined,
  branches: number[] = [1],
) => ({ userId, employeeId, branches }) as AuthenticatedUserDto;

/** A khung of Mon 07/12/2026 at branch 1, 08:00–12:00. */
const khung = (
  overrides: {
    isClosed?: boolean;
    dayClosed?: boolean;
    branchId?: number;
  } = {},
) => ({
  id: 3,
  startTime: new Date('2026-12-07T08:00:00Z'),
  endTime: new Date('2026-12-07T12:00:00Z'),
  isClosed: overrides.isClosed ?? false,
  masterShift: {
    branchId: overrides.branchId ?? 1,
    workDate: new Date('2026-12-07T00:00:00Z'),
    isClosed: overrides.dayClosed ?? false,
  },
});

describe('AvailabilityService row-scoping', () => {
  let prisma: Partial<PrismaService>;
  let service: AvailabilityService;
  const caslAbilityFactory = new CaslAbilityFactory({
    warn: jest.fn(),
  } as unknown as LoggerService);

  const unscopedAbility = caslAbilityFactory.createForUser({
    permissions: [{ action: 'read', subject: 'availability' }],
  });
  const scopedAbility = (employeeId: number) =>
    caslAbilityFactory.createForUser({
      employeeId,
      permissions: [
        {
          action: 'read',
          subject: 'availability',
          condition: { employeeId: '$self' },
        },
      ],
    });
  const managerAbility = (managedBranches: number[]) =>
    caslAbilityFactory.createForUser({
      managedBranches,
      permissions: [
        {
          action: 'read',
          subject: 'availability',
          condition: {
            subShift: {
              is: {
                masterShift: {
                  is: { branchId: { in: '$managedBranches' } },
                },
              },
            },
          },
        },
      ],
    });
  const deleteAbility = (canDelete: boolean, employeeId = 42) =>
    caslAbilityFactory.createForUser({
      employeeId,
      permissions: canDelete
        ? [{ action: 'delete', subject: 'availability' }]
        : [
            {
              action: 'delete',
              subject: 'availability',
              condition: { employeeId: '$self' },
            },
          ],
    });

  beforeEach(() => {
    prisma = {
      user: { findUnique: jest.fn() } as any,
      availability: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        delete: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      } as any,
      subShift: { findUnique: jest.fn().mockResolvedValue(khung()) } as any,
      branchScheduleConfig: {
        findUnique: jest.fn().mockResolvedValue(null),
      } as any,
    };
    jest.useFakeTimers({ now: BEFORE_DEADLINE });
    (prisma.user as any).findUnique.mockResolvedValue({
      id: 1,
      employee: { id: 42 },
    });
    service = new AvailabilityService(
      prisma as PrismaService,
      { record: jest.fn() } as any,
    );
  });

  afterEach(() => jest.useRealTimers());

  it('findAll merges a resolved condition into the where clause', async () => {
    (prisma.availability as any).findMany.mockResolvedValue([]);

    const from = new Date('2026-01-01');
    const to = new Date('2026-01-07');

    await service.findAll(from, to, scopedAbility(42));

    expect((prisma.availability as any).findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: [{ OR: [{ employeeId: 42 }] }],
        }),
      }),
    );
  });

  it('findAll is unaffected for an unscoped caller', async () => {
    (prisma.availability as any).findMany.mockResolvedValue([]);

    const from = new Date('2026-01-01');
    const to = new Date('2026-01-07');

    await service.findAll(from, to, unscopedAbility);

    expect((prisma.availability as any).findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ AND: [{}] }),
      }),
    );
  });

  it('findAll returns rows for a manager scoped to a managed branch', async () => {
    (prisma.availability as any).findMany.mockResolvedValue([]);

    const from = new Date('2026-01-01');
    const to = new Date('2026-01-07');

    await service.findAll(from, to, managerAbility([1]), 1);

    expect((prisma.availability as any).findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          subShift: expect.objectContaining({
            masterShift: { branchId: 1 },
          }),
          AND: [
            {
              OR: [
                {
                  subShift: {
                    is: {
                      masterShift: { is: { branchId: { in: [1] } } },
                    },
                  },
                },
              ],
            },
          ],
        }),
      }),
    );
  });

  it('findAll excludes rows for a branch the manager does not manage', async () => {
    (prisma.availability as any).findMany.mockResolvedValue([]);

    const from = new Date('2026-01-01');
    const to = new Date('2026-01-07');

    await service.findAll(from, to, managerAbility([]), 2);

    expect((prisma.availability as any).findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: [
            {
              OR: [
                {
                  subShift: {
                    is: { masterShift: { is: { branchId: { in: [] } } } },
                  },
                },
              ],
            },
          ],
        }),
      }),
    );
  });

  it('findAll narrows by subShiftId when provided', async () => {
    (prisma.availability as any).findMany.mockResolvedValue([]);

    const from = new Date('2026-01-01');
    const to = new Date('2026-01-07');

    await service.findAll(from, to, unscopedAbility, undefined, 118);

    expect((prisma.availability as any).findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ subShiftId: 118 }),
      }),
    );
  });

  it('findOne merges a resolved condition into the where clause', async () => {
    (prisma.availability as any).findFirst.mockResolvedValue({
      id: 1,
      employeeId: 42,
    });

    await service.findOne(1, scopedAbility(42));

    expect((prisma.availability as any).findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1, AND: [{ OR: [{ employeeId: 42 }] }] },
      }),
    );
  });

  describe('remove', () => {
    const existingRow = { id: 7, employeeId: 42, subShiftId: 1 };

    it('denies a non-owning caller with NotFoundException', async () => {
      (prisma.availability as any).findUnique.mockResolvedValue(existingRow);

      await expect(
        service.remove(7, caller(99, 1), deleteAbility(false, 1)),
      ).rejects.toThrow(NotFoundException);
      expect((prisma.availability as any).delete).not.toHaveBeenCalled();
    });

    it('allows the owning employee to delete their own row', async () => {
      (prisma.availability as any).findUnique.mockResolvedValue(existingRow);
      (prisma.availability as any).delete.mockResolvedValue(existingRow);

      const result = await service.remove(
        7,
        caller(1, 42),
        deleteAbility(false, 42),
      );

      expect(result).toEqual({ message: 'Availability deleted successfully' });
      expect((prisma.availability as any).delete).toHaveBeenCalledWith({
        where: { id: 7 },
      });
    });

    it('allows an unconditioned caller (e.g. Admin) to delete any row', async () => {
      (prisma.availability as any).findUnique.mockResolvedValue(existingRow);
      (prisma.availability as any).delete.mockResolvedValue(existingRow);

      const result = await service.remove(
        7,
        caller(5, 1),
        deleteAbility(true, 1),
      );

      expect(result).toEqual({ message: 'Availability deleted successfully' });
      expect((prisma.availability as any).delete).toHaveBeenCalledWith({
        where: { id: 7 },
      });
    });

    it('throws NotFoundException when the row does not exist', async () => {
      (prisma.availability as any).findUnique.mockResolvedValue(null);

      await expect(
        service.remove(999, caller(1, 42), deleteAbility(false, 42)),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('draft assignment masking', () => {
    const row = (
      publishedAt: Date | null,
      status: AvailabilityStatus = AvailabilityStatus.ASSIGNED,
    ) => ({
      id: 7,
      employeeId: 42,
      subShiftId: 3,
      startTime: null,
      endTime: null,
      status,
      note: null,
      createdAt: new Date(),
      createdBy: 1,
      updatedAt: new Date(),
      updatedBy: 1,
      employee: null,
      subShift: {
        id: 3,
        masterShift: {
          id: 2,
          title: 'Ngày',
          branchId: 1,
          workDate: new Date('2026-12-07'),
          publishedAt,
        },
      },
    });
    const employeeAbility = caslAbilityFactory.createForUser({
      employeeId: 42,
      permissions: [
        {
          action: 'read',
          subject: 'availability',
          condition: { employeeId: '$self' },
        },
        {
          action: 'read',
          subject: 'assignments',
          condition: EMPLOYEE_PUBLISHED_ASSIGNMENTS_CONDITION,
        },
      ],
    });
    const managerOfBranch1 = caslAbilityFactory.createForUser({
      managedBranches: [1],
      permissions: ['availability', 'assignments'].map((subjectName) => ({
        action: 'read',
        subject: subjectName,
        condition: {
          subShift: {
            is: {
              masterShift: { is: { branchId: { in: '$managedBranches' } } },
            },
          },
        },
      })),
    });
    const range = [new Date('2026-12-07'), new Date('2026-12-14')] as const;

    it('shows ASSIGNED as REGISTERED to an employee while the day is a draft', async () => {
      (prisma.availability as any).findMany.mockResolvedValue([row(null)]);
      const [result] = await service.findAll(...range, employeeAbility);
      expect(result.status).toBe(AvailabilityStatus.REGISTERED);
    });

    it('shows ASSIGNED once the day is published', async () => {
      (prisma.availability as any).findFirst.mockResolvedValue(row(new Date()));
      const result = await service.findOne(7, employeeAbility);
      expect(result.status).toBe(AvailabilityStatus.ASSIGNED);
    });

    it('never masks for a manager of the branch', async () => {
      (prisma.availability as any).findMany.mockResolvedValue([row(null)]);
      const [result] = await service.findAll(...range, managerOfBranch1);
      expect(result.status).toBe(AvailabilityStatus.ASSIGNED);
    });

    it('masks the update response too', async () => {
      (prisma.availability as any).findUnique.mockResolvedValue(row(null));
      (prisma.availability as any).update = jest
        .fn()
        .mockResolvedValue({ ...row(null), note: 'đổi' });
      const result = await service.update(
        7,
        { note: 'đổi' },
        1,
        employeeAbility,
      );
      expect(result.status).toBe(AvailabilityStatus.REGISTERED);
    });

    it('leaves other statuses untouched', async () => {
      (prisma.availability as any).findMany.mockResolvedValue([
        row(null, AvailabilityStatus.CANCELLED),
      ]);
      const [result] = await service.findAll(...range, employeeAbility);
      expect(result.status).toBe(AvailabilityStatus.CANCELLED);
    });
  });
  describe('registration rules', () => {
    const createAbility = caslAbilityFactory.createForUser({
      employeeId: 42,
      permissions: [
        {
          action: 'create',
          subject: 'availability',
          condition: { employeeId: '$self' },
        },
      ],
    });
    const dto = { employeeId: 42, subShiftId: 3 };
    const created = {
      id: 9,
      employeeId: 42,
      subShiftId: 3,
      status: AvailabilityStatus.REGISTERED,
      subShift: { masterShift: { branchId: 1, publishedAt: null } },
    };
    const existing = { id: 7, employeeId: 42, subShiftId: 3 };

    const expectCode = async (promise: Promise<unknown>, code: string) => {
      const error = await promise.then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error).toBeDefined();
      expect((error as any).getResponse().details).toEqual({ code });
      return error;
    };

    describe('create', () => {
      it('creates REGISTERED before the deadline at an own branch', async () => {
        (prisma.availability as any).create.mockResolvedValue(created);
        await service.create(dto, caller(1, 42), createAbility);
        expect((prisma.availability as any).create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              status: AvailabilityStatus.REGISTERED,
            }),
          }),
        );
      });

      it('rejects a khung at another branch with 403 BRANCH_NOT_MEMBER', async () => {
        const error = await expectCode(
          service.create(dto, caller(1, 42, [2]), createAbility),
          'BRANCH_NOT_MEMBER',
        );
        expect(error).toBeInstanceOf(ForbiddenException);
        expect((prisma.availability as any).create).not.toHaveBeenCalled();
      });

      it.each([
        ['a closed khung', { isClosed: true }],
        ['a closed day', { dayClosed: true }],
      ])('rejects %s with 409 SHIFT_CLOSED', async (_label, flags) => {
        (prisma.subShift as any).findUnique.mockResolvedValue(khung(flags));
        const error = await expectCode(
          service.create(dto, caller(1, 42), createAbility),
          'SHIFT_CLOSED',
        );
        expect(error).toBeInstanceOf(ConflictException);
        expect((prisma.availability as any).create).not.toHaveBeenCalled();
      });

      it('rejects after the deadline with 409 REGISTRATION_CLOSED', async () => {
        jest.setSystemTime(AFTER_DEADLINE);
        const error = await expectCode(
          service.create(dto, caller(1, 42), createAbility),
          'REGISTRATION_CLOSED',
        );
        expect(error).toBeInstanceOf(ConflictException);
        expect((prisma.availability as any).create).not.toHaveBeenCalled();
      });

      it("uses the branch's availabilityCloseHoursBefore", async () => {
        (prisma.branchScheduleConfig as any).findUnique.mockResolvedValue({
          availabilityCloseHoursBefore: 48,
        });
        // Sat 05/12 08:00 shop time, past a Sat 00:00 deadline
        jest.setSystemTime(new Date('2026-12-05T01:00:00Z'));
        await expectCode(
          service.create(dto, caller(1, 42), createAbility),
          'REGISTRATION_CLOSED',
        );
        expect(
          (prisma.branchScheduleConfig as any).findUnique,
        ).toHaveBeenCalledWith(
          expect.objectContaining({ where: { branchId: 1 } }),
        );
      });

      it('still 404s on a missing khung before the branch check', async () => {
        (prisma.subShift as any).findUnique.mockResolvedValue(null);
        await expect(
          service.create(dto, caller(1, 42, []), createAbility),
        ).rejects.toThrow(NotFoundException);
      });

      it('still 403s when registering for another employee', async () => {
        await expect(
          service.create(
            { ...dto, employeeId: 7 },
            caller(1, 42),
            createAbility,
          ),
        ).rejects.toThrow(
          'Employees can only create availability for themselves',
        );
      });
    });

    describe('update', () => {
      beforeEach(() => {
        (prisma.availability as any).findUnique.mockResolvedValue(existing);
        (prisma.availability as any).update.mockResolvedValue(created);
      });

      it('updates before the deadline', async () => {
        await service.update(7, { note: 'x' }, 1, createAbility);
        expect((prisma.availability as any).update).toHaveBeenCalled();
      });

      it('rejects after the deadline', async () => {
        jest.setSystemTime(AFTER_DEADLINE);
        await expectCode(
          service.update(7, { note: 'x' }, 1, createAbility),
          'REGISTRATION_CLOSED',
        );
        expect((prisma.availability as any).update).not.toHaveBeenCalled();
      });

      it('rejects on a closed khung', async () => {
        (prisma.subShift as any).findUnique.mockResolvedValue(
          khung({ isClosed: true }),
        );
        await expectCode(
          service.update(7, { note: 'x' }, 1, createAbility),
          'SHIFT_CLOSED',
        );
      });
    });

    describe('remove', () => {
      beforeEach(() => {
        (prisma.availability as any).findUnique.mockResolvedValue(existing);
        (prisma.availability as any).delete.mockResolvedValue(existing);
      });

      it('rejects withdrawing an own registration after the deadline', async () => {
        jest.setSystemTime(AFTER_DEADLINE);
        await expectCode(
          service.remove(7, caller(1, 42), deleteAbility(false, 42)),
          'REGISTRATION_CLOSED',
        );
        expect((prisma.availability as any).delete).not.toHaveBeenCalled();
      });

      it("lets an Admin remove someone else's row after the deadline", async () => {
        jest.setSystemTime(AFTER_DEADLINE);
        await service.remove(7, caller(5, undefined), deleteAbility(true, 1));
        expect((prisma.availability as any).delete).toHaveBeenCalled();
      });

      it('allows withdrawing from a closed khung before the deadline', async () => {
        (prisma.subShift as any).findUnique.mockResolvedValue(
          khung({ isClosed: true }),
        );
        await service.remove(7, caller(1, 42), deleteAbility(false, 42));
        expect((prisma.availability as any).delete).toHaveBeenCalled();
      });
    });
  });
});
