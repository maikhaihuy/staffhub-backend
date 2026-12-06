/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { SubShiftType } from '@prisma/client';
import { AppModule } from './../src/app.module';
import { PrismaService } from '@modules/prisma/prisma.service';

/**
 * End-to-end coverage for optional-leave-replacement (B36 remainder, D9):
 * staff file leave without a replacement; only an approver names, changes
 * or clears it; a leave may be approved without one.
 *
 * Requires DATABASE_URL to point at a reachable, seeded database.
 */
describe('Leave request optional replacement (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let employeeToken: string;
  let managerToken: string;
  let updaterToken: string;
  const userIds: number[] = [];
  let updaterRoleId: number;

  let employeeId: number;
  let colleagueId: number;
  let branchId: number;
  let ownAssignmentId: number;

  const server = () => app.getHttpServer();
  const as = (token: string) => (r: request.Test) =>
    r.set('Authorization', `Bearer ${token}`);

  const login = async (username: string, password: string) =>
    (
      await request(server())
        .post('/auth/login')
        .send({ username, password })
        .expect(200)
    ).body.accessToken as string;

  const createUser = async (
    phoneNumber: string,
    roleIds: number[],
    password: string,
  ) => {
    const id = (
      await as(adminToken)(request(server()).post('/users'))
        .send({
          phoneNumber,
          fullName: `E2E Leave ${phoneNumber}`,
          status: 'ACTIVE',
          roleIds,
          password,
        })
        .expect(201)
    ).body.id as number;
    userIds.push(id);
    return id;
  };

  /** Files a PENDING leave for the dev employee's own shift (as staff). */
  const fileOwnLeave = async () =>
    (
      await as(employeeToken)(request(server()).post('/leave-requests'))
        .send({ assignmentId: ownAssignmentId, absenceEmployeeId: employeeId })
        .expect(201)
    ).body as {
      id: number;
      status: string;
      replacementEmployeeId: unknown;
      replacementEmployee?: unknown;
    };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    prisma = moduleFixture.get(PrismaService);

    adminToken = await login('settings', 'ChangeMe!123');
    employeeToken = await login('0900000001', 'DevLogin!123');
    employeeId = (
      await prisma.employee.findUniqueOrThrow({
        where: { phoneNumber: '0900000001' },
      })
    ).id;

    const stamp = Date.now().toString();
    branchId = (
      await prisma.branch.create({
        data: {
          name: `E2E Leave ${stamp}`,
          abbreviation: `LR${stamp.slice(-6)}`,
          address: 'n/a',
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;
    const masterShift = await prisma.masterShift.create({
      data: {
        branchId,
        workDate: new Date('2026-12-09'),
        title: 'Ngày',
        startTime: new Date('2026-12-09T08:00:00Z'),
        endTime: new Date('2026-12-09T21:30:00Z'),
        createdBy: 1,
        updatedBy: 1,
      },
    });
    const subShift = await prisma.subShift.create({
      data: {
        masterShiftId: masterShift.id,
        title: 'Sáng',
        type: SubShiftType.MAIN,
        startTime: new Date('2026-12-09T08:00:00Z'),
        endTime: new Date('2026-12-09T12:00:00Z'),
        createdBy: 1,
        updatedBy: 1,
      },
    });
    colleagueId = (
      await prisma.employee.create({
        data: {
          fullName: 'E2E Leave Colleague',
          phoneNumber: `0907${stamp.slice(-6)}`,
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;
    ownAssignmentId = (
      await prisma.assignment.create({
        data: {
          employeeId,
          subShiftId: subShift.id,
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;

    const roles = (await as(adminToken)(request(server()).get('/roles')))
      .body as { id: number; name: string }[];
    const password = 'E2ELeaveReplacement!123';

    // Manager of the fixture branch (holds update + approve).
    const managerPhone = `0905${stamp.slice(-6)}`;
    const managerUserId = await createUser(
      managerPhone,
      [roles.find((r) => r.name === 'Manager')!.id],
      password,
    );
    await as(adminToken)(
      request(server()).post(`/users/${managerUserId}/manager-branches`),
    )
      .send({ branchIds: [branchId] })
      .expect(201);
    managerToken = await login(managerPhone, password);

    // A custom role with read + update on leave requests but no approve.
    const permissionId = async (action: string) =>
      (
        await prisma.permission.findFirstOrThrow({
          where: { action, subject: 'leave-requests' },
        })
      ).id;
    updaterRoleId = (
      await as(adminToken)(request(server()).post('/roles'))
        .send({
          name: `E2E Leave Updater ${stamp}`,
          permissionIds: [
            await permissionId('read'),
            await permissionId('update'),
          ],
        })
        .expect(201)
    ).body.id as number;
    const updaterPhone = `0904${stamp.slice(-6)}`;
    await createUser(updaterPhone, [updaterRoleId], password);
    updaterToken = await login(updaterPhone, password);
  }, 30000);

  afterAll(async () => {
    for (const id of userIds) {
      await as(adminToken)(request(server()).delete(`/users/${id}`)).catch(
        () => {},
      );
    }
    if (updaterRoleId) {
      await as(adminToken)(
        request(server()).delete(`/roles/${updaterRoleId}`),
      ).catch(() => {});
    }
    // Cascades master shift -> sub shift -> assignment -> leave requests.
    if (branchId) {
      await prisma.branch.delete({ where: { id: branchId } }).catch(() => {});
    }
    if (colleagueId) {
      await prisma.employee
        .delete({ where: { id: colleagueId } })
        .catch(() => {});
    }
    await app?.close();
  });

  it('staff file a leave without a replacement (PENDING, replacement null)', async () => {
    const leave = await fileOwnLeave();
    expect(leave.status).toBe('PENDING');
    expect(leave.replacementEmployeeId).toBeNull();
    expect(leave.replacementEmployee).toBeUndefined();
  });

  it('staff cannot name a replacement (403, nothing created)', async () => {
    const before = await prisma.leaveRequest.count({
      where: { assignmentId: ownAssignmentId },
    });
    await as(employeeToken)(request(server()).post('/leave-requests'))
      .send({
        assignmentId: ownAssignmentId,
        absenceEmployeeId: employeeId,
        replacementEmployeeId: colleagueId,
      })
      .expect(403);
    expect(
      await prisma.leaveRequest.count({
        where: { assignmentId: ownAssignmentId },
      }),
    ).toBe(before);
  });

  it('approver sets the replacement later, then clears it with null', async () => {
    const { id } = await fileOwnLeave();

    const set = await as(managerToken)(
      request(server()).put(`/leave-requests/${id}`),
    )
      .send({ replacementEmployeeId: colleagueId })
      .expect(200);
    expect(set.body.replacementEmployeeId).toBe(colleagueId);

    const cleared = await as(managerToken)(
      request(server()).put(`/leave-requests/${id}`),
    )
      .send({ replacementEmployeeId: null })
      .expect(200);
    expect(cleared.body.replacementEmployeeId).toBeNull();
    expect(cleared.body.replacementEmployee).toBeUndefined();
  });

  it('approver approves a leave with no replacement', async () => {
    const { id } = await fileOwnLeave();
    const res = await as(managerToken)(
      request(server()).put(`/leave-requests/${id}`),
    )
      .send({ status: 'APPROVED' })
      .expect(200);
    expect(res.body.status).toBe('APPROVED');
    expect(res.body.replacementEmployeeId).toBeNull();
  });

  it('a non-approver cannot set or clear the replacement, but may edit the reason', async () => {
    const { id } = await fileOwnLeave();
    await as(managerToken)(request(server()).put(`/leave-requests/${id}`))
      .send({ replacementEmployeeId: colleagueId })
      .expect(200);

    await as(updaterToken)(request(server()).put(`/leave-requests/${id}`))
      .send({ replacementEmployeeId: null })
      .expect(403);
    await as(updaterToken)(request(server()).put(`/leave-requests/${id}`))
      .send({ replacementEmployeeId: employeeId })
      .expect(403);
    expect(
      (await prisma.leaveRequest.findUniqueOrThrow({ where: { id } }))
        .replacementEmployeeId,
    ).toBe(colleagueId);

    await as(updaterToken)(request(server()).put(`/leave-requests/${id}`))
      .send({ reason: 'Ốm' })
      .expect(200);
    await as(updaterToken)(request(server()).put(`/leave-requests/${id}`))
      .send({ note: 'Đã báo quản lý' })
      .expect(200);
  });

  it('replacement must be a different, existing employee', async () => {
    const onBehalf = {
      assignmentId: ownAssignmentId,
      absenceEmployeeId: employeeId,
    };
    await as(managerToken)(request(server()).post('/leave-requests'))
      .send({ ...onBehalf, replacementEmployeeId: employeeId })
      .expect(400);
    await as(managerToken)(request(server()).post('/leave-requests'))
      .send({ ...onBehalf, replacementEmployeeId: 999999999 })
      .expect(404);

    const { id } = await fileOwnLeave();
    await as(managerToken)(request(server()).put(`/leave-requests/${id}`))
      .send({ replacementEmployeeId: employeeId })
      .expect(400);
    await as(managerToken)(request(server()).put(`/leave-requests/${id}`))
      .send({ replacementEmployeeId: 999999999 })
      .expect(404);
  });
});
