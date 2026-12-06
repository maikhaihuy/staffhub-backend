/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { LeaveRequestsService } from './leave-requests.service';
import { PrismaService } from '../prisma/prisma.service';
import { CaslAbilityFactory } from '@modules/casl/casl-ability.factory';
import { LoggerService } from '@common/logger/logger.service';

describe('LeaveRequestsService row-scoping', () => {
  let prisma: Partial<PrismaService>;
  let service: LeaveRequestsService;
  const caslAbilityFactory = new CaslAbilityFactory({
    warn: jest.fn(),
  } as unknown as LoggerService);

  const unscopedAbility = caslAbilityFactory.createForUser({
    permissions: [
      { action: 'read', subject: 'leave-requests' },
      { action: 'create', subject: 'leave-requests' },
      { action: 'cancel', subject: 'leave-requests' },
    ],
  });
  const scopedAbility = (employeeId: number) =>
    caslAbilityFactory.createForUser({
      employeeId,
      permissions: [
        {
          action: 'read',
          subject: 'leave-requests',
          condition: { absenceEmployeeId: '$self' },
        },
        {
          action: 'create',
          subject: 'leave-requests',
          condition: { absenceEmployeeId: '$self' },
        },
        {
          action: 'cancel',
          subject: 'leave-requests',
          condition: { absenceEmployeeId: '$self' },
        },
      ],
    });

  let auditLogsService: { record: jest.Mock };

  beforeEach(() => {
    prisma = {
      assignment: { findUnique: jest.fn() } as any,
      employee: { findUnique: jest.fn() } as any,
      leaveRequest: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      } as any,
    };
    auditLogsService = { record: jest.fn() };
    service = new LeaveRequestsService(
      prisma as PrismaService,
      auditLogsService as any,
    );
  });

  describe('findAll', () => {
    it('applies no filter for an unscoped caller', async () => {
      (prisma.leaveRequest as any).findMany.mockResolvedValue([]);

      await service.findAll(unscopedAbility);

      expect((prisma.leaveRequest as any).findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { AND: [{}] } }),
      );
    });

    it('filters to the caller when a self-scoped grant is present', async () => {
      (prisma.leaveRequest as any).findMany.mockResolvedValue([]);

      await service.findAll(scopedAbility(42));

      expect((prisma.leaveRequest as any).findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { AND: [{ OR: [{ absenceEmployeeId: 42 }] }] },
        }),
      );
    });
  });

  describe('findOne', () => {
    it('404s when the row exists but belongs to another employee', async () => {
      (prisma.leaveRequest as any).findFirst.mockResolvedValue(null);

      await expect(
        service.findOne(1, scopedAbility(42)),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect((prisma.leaveRequest as any).findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 1, AND: [{ OR: [{ absenceEmployeeId: 42 }] }] },
        }),
      );
    });
  });

  describe('create', () => {
    it('ignores a spoofed absenceEmployeeId when the caller is self-scoped', async () => {
      (prisma.assignment as any).findUnique.mockResolvedValue({
        id: 5,
        employeeId: 42,
      });
      (prisma.employee as any).findUnique.mockResolvedValueOnce({ id: 42 }); // absence employee lookup
      (prisma.leaveRequest as any).create.mockResolvedValue({
        id: 1,
        absenceEmployeeId: 42,
      });

      await service.create(
        {
          assignmentId: 5,
          absenceEmployeeId: 99,
        } as any,
        1,
        scopedAbility(42),
        42,
      );

      expect((prisma.leaveRequest as any).create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ absenceEmployeeId: 42 }),
        }),
      );
    });

    it('uses the body absenceEmployeeId for an unscoped caller (Manager filing on behalf of another employee)', async () => {
      (prisma.assignment as any).findUnique.mockResolvedValue({
        id: 5,
        employeeId: 99,
      });
      (prisma.employee as any).findUnique
        .mockResolvedValueOnce({ id: 99 })
        .mockResolvedValueOnce({ id: 7 });
      (prisma.leaveRequest as any).create.mockResolvedValue({
        id: 1,
        absenceEmployeeId: 99,
      });

      await service.create(
        {
          assignmentId: 5,
          absenceEmployeeId: 99,
        } as any,
        1,
        unscopedAbility,
        3,
      );

      expect((prisma.leaveRequest as any).create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ absenceEmployeeId: 99 }),
        }),
      );
    });

    it("400s when the absence employee isn't assigned to the shift", async () => {
      (prisma.assignment as any).findUnique.mockResolvedValue({
        id: 5,
        employeeId: 99,
      });
      await expect(
        service.create(
          {
            assignmentId: 5,
            absenceEmployeeId: 42,
          } as any,
          1,
          scopedAbility(42),
          42,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect((prisma.leaveRequest as any).create).not.toHaveBeenCalled();
    });

    describe('status on create (B36)', () => {
      const approverAbility = caslAbilityFactory.createForUser({
        permissions: [
          { action: 'create', subject: 'leave-requests' },
          { action: 'approve', subject: 'leave-requests' },
        ],
      });

      beforeEach(() => {
        (prisma.assignment as any).findUnique.mockResolvedValue({
          id: 5,
          employeeId: 42,
          subShift: { masterShift: { branchId: 3 } },
        });
        (prisma.employee as any).findUnique
          .mockResolvedValueOnce({ id: 42 })
          .mockResolvedValueOnce({ id: 7 });
        (prisma.leaveRequest as any).create.mockResolvedValue({ id: 1 });
      });

      it.each(['APPROVED', 'REJECTED'])(
        '403s a non-approver filing a %s leave',
        async (status) => {
          await expect(
            service.create(
              {
                assignmentId: 5,
                absenceEmployeeId: 42,
                status,
              } as any,
              1,
              scopedAbility(42),
              42,
            ),
          ).rejects.toBeInstanceOf(ForbiddenException);
          expect((prisma.leaveRequest as any).create).not.toHaveBeenCalled();
          expect(auditLogsService.record).not.toHaveBeenCalled();
        },
      );

      it('creates PENDING when status is omitted', async () => {
        await service.create(
          {
            assignmentId: 5,
            absenceEmployeeId: 42,
          } as any,
          1,
          scopedAbility(42),
          42,
        );
        expect((prisma.leaveRequest as any).create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ status: 'PENDING' }),
          }),
        );
      });

      it('403s an approver whose grant does not match this row (branch-scoped)', async () => {
        const otherBranchApprover = caslAbilityFactory.createForUser({
          managedBranches: [9],
          permissions: [
            { action: 'create', subject: 'leave-requests' },
            {
              action: 'approve',
              subject: 'leave-requests',
              condition: {
                assignment: {
                  is: {
                    subShift: {
                      is: {
                        masterShift: {
                          is: { branchId: { in: '$managedBranches' } },
                        },
                      },
                    },
                  },
                },
              },
            },
          ],
        });
        await expect(
          service.create(
            {
              assignmentId: 5,
              absenceEmployeeId: 42,
              replacementEmployeeId: 7,
              status: 'APPROVED',
            } as any,
            1,
            otherBranchApprover,
          ),
        ).rejects.toBeInstanceOf(ForbiddenException);
      });

      it('lets a branch-scoped approver of this branch file an APPROVED leave', async () => {
        const branchApprover = caslAbilityFactory.createForUser({
          managedBranches: [3],
          permissions: [
            { action: 'create', subject: 'leave-requests' },
            {
              action: 'approve',
              subject: 'leave-requests',
              condition: {
                assignment: {
                  is: {
                    subShift: {
                      is: {
                        masterShift: {
                          is: { branchId: { in: '$managedBranches' } },
                        },
                      },
                    },
                  },
                },
              },
            },
          ],
        });
        await service.create(
          {
            assignmentId: 5,
            absenceEmployeeId: 42,
            replacementEmployeeId: 7,
            status: 'APPROVED',
          } as any,
          1,
          branchApprover,
        );
        expect((prisma.leaveRequest as any).create).toHaveBeenCalled();
      });

      it('lets an approver file an APPROVED leave', async () => {
        await service.create(
          {
            assignmentId: 5,
            absenceEmployeeId: 42,
            replacementEmployeeId: 7,
            status: 'APPROVED',
          } as any,
          1,
          approverAbility,
        );
        expect((prisma.leaveRequest as any).create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ status: 'APPROVED' }),
          }),
        );
      });
    });

    describe('replacement on create (B36 remainder, D9)', () => {
      const approverAbility = caslAbilityFactory.createForUser({
        permissions: [
          { action: 'create', subject: 'leave-requests' },
          { action: 'approve', subject: 'leave-requests' },
        ],
      });

      beforeEach(() => {
        (prisma.assignment as any).findUnique.mockResolvedValue({
          id: 5,
          employeeId: 42,
          subShift: { masterShift: { branchId: 3 } },
        });
        (prisma.leaveRequest as any).create.mockResolvedValue({ id: 1 });
      });

      it('creates a leave with no replacement', async () => {
        (prisma.employee as any).findUnique.mockResolvedValueOnce({ id: 42 });

        await service.create(
          { assignmentId: 5, absenceEmployeeId: 42 } as any,
          1,
          scopedAbility(42),
          42,
        );

        expect((prisma.employee as any).findUnique).toHaveBeenCalledTimes(1);
        expect((prisma.leaveRequest as any).create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              replacementEmployeeId: null,
              status: 'PENDING',
            }),
          }),
        );
      });

      it('403s staff naming a replacement', async () => {
        await expect(
          service.create(
            {
              assignmentId: 5,
              absenceEmployeeId: 42,
              replacementEmployeeId: 7,
            } as any,
            1,
            scopedAbility(42),
            42,
          ),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect((prisma.employee as any).findUnique).not.toHaveBeenCalled();
        expect((prisma.leaveRequest as any).create).not.toHaveBeenCalled();
      });

      it('lets an approver name a replacement', async () => {
        (prisma.employee as any).findUnique
          .mockResolvedValueOnce({ id: 42 })
          .mockResolvedValueOnce({ id: 7 });

        await service.create(
          {
            assignmentId: 5,
            absenceEmployeeId: 42,
            replacementEmployeeId: 7,
          } as any,
          1,
          approverAbility,
          3,
        );

        expect((prisma.leaveRequest as any).create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ replacementEmployeeId: 7 }),
          }),
        );
      });

      it('400s an approver naming the absent employee as replacement', async () => {
        (prisma.employee as any).findUnique.mockResolvedValue({ id: 42 });

        await expect(
          service.create(
            {
              assignmentId: 5,
              absenceEmployeeId: 42,
              replacementEmployeeId: 42,
            } as any,
            1,
            approverAbility,
            3,
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
      });

      it('404s an approver naming an unknown replacement', async () => {
        (prisma.employee as any).findUnique
          .mockResolvedValueOnce({ id: 42 })
          .mockResolvedValueOnce(null);

        await expect(
          service.create(
            {
              assignmentId: 5,
              absenceEmployeeId: 42,
              replacementEmployeeId: 777,
            } as any,
            1,
            approverAbility,
            3,
          ),
        ).rejects.toBeInstanceOf(NotFoundException);
      });
    });

    it('records an audit log entry on success', async () => {
      (prisma.assignment as any).findUnique.mockResolvedValue({
        id: 5,
        employeeId: 42,
      });
      (prisma.employee as any).findUnique
        .mockResolvedValueOnce({ id: 42 })
        .mockResolvedValueOnce({ id: 7 });
      (prisma.leaveRequest as any).create.mockResolvedValue({
        id: 1,
        absenceEmployeeId: 42,
      });

      await service.create(
        {
          assignmentId: 5,
          absenceEmployeeId: 42,
        } as any,
        9,
        scopedAbility(42),
        42,
      );

      expect(auditLogsService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 9,
          action: 'create',
          subject: 'leave-requests',
          entityId: 1,
        }),
      );
    });
  });

  describe('update: status (B36)', () => {
    const existing = {
      id: 1,
      absenceEmployeeId: 42,
      replacementEmployeeId: 7,
      status: 'PENDING',
      assignment: {
        id: 5,
        employeeId: 42,
        subShift: { masterShift: { branchId: 3 } },
      },
    };
    const updaterAbility = caslAbilityFactory.createForUser({
      permissions: [{ action: 'update', subject: 'leave-requests' }],
    });
    const approverAbility = caslAbilityFactory.createForUser({
      permissions: [
        { action: 'update', subject: 'leave-requests' },
        { action: 'approve', subject: 'leave-requests' },
      ],
    });

    beforeEach(() => {
      (prisma.leaveRequest as any).findUnique = jest
        .fn()
        .mockResolvedValue(existing);
      (prisma.leaveRequest as any).update = jest
        .fn()
        .mockResolvedValue({ id: 1 });
    });

    it('403s an updater without approve deciding the leave', async () => {
      await expect(
        service.update(1, { status: 'APPROVED' } as any, 9, updaterAbility),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect((prisma.leaveRequest as any).update).not.toHaveBeenCalled();
    });

    it('lets an updater edit the reason', async () => {
      await service.update(1, { reason: 'x' } as any, 9, updaterAbility);
      expect((prisma.leaveRequest as any).update).toHaveBeenCalled();
    });

    it('lets an approver decide via update', async () => {
      await service.update(
        1,
        { status: 'APPROVED' } as any,
        9,
        approverAbility,
      );
      expect((prisma.leaveRequest as any).update).toHaveBeenCalled();
    });
    it('403s an updater without approve setting or clearing the replacement', async () => {
      for (const replacementEmployeeId of [8, null]) {
        await expect(
          service.update(
            1,
            { replacementEmployeeId } as any,
            9,
            updaterAbility,
          ),
        ).rejects.toBeInstanceOf(ForbiddenException);
      }
      expect((prisma.leaveRequest as any).update).not.toHaveBeenCalled();
    });

    it('lets an approver set the replacement later', async () => {
      (prisma as any).employee.findUnique.mockResolvedValue({ id: 8 });
      await service.update(
        1,
        { replacementEmployeeId: 8 } as any,
        9,
        approverAbility,
      );
      expect((prisma.leaveRequest as any).update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ replacementEmployeeId: 8 }),
        }),
      );
    });

    it('400s/404s an approver naming the absent or an unknown employee', async () => {
      (prisma as any).employee.findUnique.mockResolvedValueOnce({ id: 42 });
      await expect(
        service.update(
          1,
          { replacementEmployeeId: 42 } as any,
          9,
          approverAbility,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      (prisma as any).employee.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.update(
          1,
          { replacementEmployeeId: 777 } as any,
          9,
          approverAbility,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect((prisma.leaveRequest as any).update).not.toHaveBeenCalled();
    });

    it('lets an approver clear the replacement with null', async () => {
      await service.update(
        1,
        { replacementEmployeeId: null } as any,
        9,
        approverAbility,
      );
      expect((prisma as any).employee.findUnique).not.toHaveBeenCalled();
      expect((prisma.leaveRequest as any).update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ replacementEmployeeId: null }),
        }),
      );
    });

    it('lets an approver approve a leave with no replacement', async () => {
      (prisma.leaveRequest as any).findUnique.mockResolvedValue({
        ...existing,
        replacementEmployeeId: null,
      });
      await service.update(
        1,
        { status: 'APPROVED' } as any,
        9,
        approverAbility,
      );
      expect((prisma.leaveRequest as any).update).toHaveBeenCalled();
    });
  });

  describe('cancel', () => {
    it('404s (not 403) when the leave request belongs to another employee', async () => {
      (prisma.leaveRequest as any).findFirst.mockResolvedValue(null);

      await expect(
        service.cancel(1, 99, scopedAbility(42)),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect((prisma.leaveRequest as any).update).not.toHaveBeenCalled();
      expect(auditLogsService.record).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('records an audit log entry with the deleted row as `before`', async () => {
      (prisma.leaveRequest as any).delete.mockResolvedValue({
        id: 1,
        absenceEmployeeId: 42,
      });

      await service.remove(1, 9);

      expect(auditLogsService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 9,
          action: 'delete',
          subject: 'leave-requests',
          entityId: 1,
          before: { id: 1, absenceEmployeeId: 42 },
        }),
      );
    });
  });
});
