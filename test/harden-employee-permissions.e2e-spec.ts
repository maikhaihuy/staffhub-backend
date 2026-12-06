/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { SubShiftType, TaskType } from '@prisma/client';
import { AppModule } from './../src/app.module';
import { PrismaService } from '@modules/prisma/prisma.service';

/**
 * End-to-end coverage for harden-employee-permissions (B30/B31/B32) with the
 * seeded Employee role (dev employee) and a Manager of the fixture branch:
 * - Employee reads only their own employee record;
 * - Employee may not create time logs / attendance history; privileged
 *   time-log fields and MANAGER_ADJUST stay with the Manager;
 * - tasks are completed as self unless the caller may update the task.
 *
 * Requires DATABASE_URL to point at a reachable, seeded database.
 */
describe('Harden Employee permissions (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let employeeToken: string;
  let managerToken: string;
  let managerUserId: number;
  let otherManagerToken: string;
  let otherManagerUserId: number;
  let otherBranchId: number;

  let employeeId: number;
  let colleagueId: number;
  let branchId: number;
  let ownAssignmentId: number;
  let colleagueAssignmentId: number;
  let taskId: number;

  const server = () => app.getHttpServer();
  const as = (token: string) => (r: request.Test) =>
    r.set('Authorization', `Bearer ${token}`);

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

    adminToken = (
      await request(server())
        .post('/auth/login')
        .send({ username: 'settings', password: 'ChangeMe!123' })
    ).body.accessToken as string;
    employeeToken = (
      await request(server())
        .post('/auth/login')
        .send({ username: '0900000001', password: 'DevLogin!123' })
    ).body.accessToken as string;
    employeeId = (
      await prisma.employee.findUniqueOrThrow({
        where: { phoneNumber: '0900000001' },
      })
    ).id;

    const stamp = Date.now().toString();
    branchId = (
      await prisma.branch.create({
        data: {
          name: `E2E Harden ${stamp}`,
          abbreviation: `HE${stamp.slice(-6)}`,
          address: 'n/a',
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;
    const masterShift = await prisma.masterShift.create({
      data: {
        branchId,
        workDate: new Date('2026-12-08'),
        title: 'Ngày',
        startTime: new Date('2026-12-08T08:00:00Z'),
        endTime: new Date('2026-12-08T21:30:00Z'),
        createdBy: 1,
        updatedBy: 1,
      },
    });
    const subShift = await prisma.subShift.create({
      data: {
        masterShiftId: masterShift.id,
        title: 'Sáng',
        type: SubShiftType.MAIN,
        startTime: new Date('2026-12-08T08:00:00Z'),
        endTime: new Date('2026-12-08T12:00:00Z'),
        createdBy: 1,
        updatedBy: 1,
      },
    });
    colleagueId = (
      await prisma.employee.create({
        data: {
          fullName: 'E2E Harden Colleague',
          phoneNumber: `0908${stamp.slice(-6)}`,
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
    colleagueAssignmentId = (
      await prisma.assignment.create({
        data: {
          employeeId: colleagueId,
          subShiftId: subShift.id,
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;
    taskId = (
      await prisma.task.create({
        data: {
          subShiftId: subShift.id,
          title: 'Lau quầy',
          type: TaskType.DEDICATED,
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;

    // Manager of the fixture branch.
    const roles = (await as(adminToken)(request(server()).get('/roles')))
      .body as { id: number; name: string }[];
    const managerPhone = `0909${stamp.slice(-6)}`;
    const managerPassword = 'E2EHardenManager!123';
    managerUserId = (
      await as(adminToken)(request(server()).post('/users'))
        .send({
          phoneNumber: managerPhone,
          fullName: 'E2E Harden Manager',
          status: 'ACTIVE',
          roleIds: [roles.find((r) => r.name === 'Manager')!.id],
          password: managerPassword,
        })
        .expect(201)
    ).body.id as number;
    await as(adminToken)(
      request(server()).post(`/users/${managerUserId}/manager-branches`),
    )
      .send({ branchIds: [branchId] })
      .expect(201);
    managerToken = (
      await request(server())
        .post('/auth/login')
        .send({ username: managerPhone, password: managerPassword })
        .expect(200)
    ).body.accessToken as string;

    // Manager of a different branch only.
    otherBranchId = (
      await prisma.branch.create({
        data: {
          name: `E2E Harden Other ${stamp}`,
          abbreviation: `HO${stamp.slice(-6)}`,
          address: 'n/a',
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;
    const otherPhone = `0906${stamp.slice(-6)}`;
    otherManagerUserId = (
      await as(adminToken)(request(server()).post('/users'))
        .send({
          phoneNumber: otherPhone,
          fullName: 'E2E Harden Other Manager',
          status: 'ACTIVE',
          roleIds: [roles.find((r) => r.name === 'Manager')!.id],
          password: managerPassword,
        })
        .expect(201)
    ).body.id as number;
    await as(adminToken)(
      request(server()).post(`/users/${otherManagerUserId}/manager-branches`),
    )
      .send({ branchIds: [otherBranchId] })
      .expect(201);
    otherManagerToken = (
      await request(server())
        .post('/auth/login')
        .send({ username: otherPhone, password: managerPassword })
        .expect(200)
    ).body.accessToken as string;
  }, 30000);

  afterAll(async () => {
    if (otherManagerUserId) {
      await as(adminToken)(
        request(server()).delete(`/users/${otherManagerUserId}`),
      ).catch(() => {});
    }
    if (otherBranchId) {
      await prisma.branch
        .delete({ where: { id: otherBranchId } })
        .catch(() => {});
    }
    if (managerUserId) {
      await as(adminToken)(
        request(server()).delete(`/users/${managerUserId}`),
      ).catch(() => {});
    }
    if (taskId) {
      await prisma.taskCompletion
        .deleteMany({ where: { taskId } })
        .catch(() => {});
    }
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

  describe('B30: Employee reads only their own employee record', () => {
    it('GET /employees returns only the caller', async () => {
      const res = await as(employeeToken)(
        request(server()).get('/employees'),
      ).expect(200);
      expect(res.body.map((e: { id: number }) => e.id)).toEqual([employeeId]);
    });

    it('GET /employees/:id 404s for a colleague, 200s for self', async () => {
      await as(employeeToken)(
        request(server()).get(`/employees/${colleagueId}`),
      ).expect(404);
      await as(employeeToken)(
        request(server()).get(`/employees/${employeeId}`),
      ).expect(200);
    });

    it('Admin still reads any employee', async () => {
      await as(adminToken)(
        request(server()).get(`/employees/${colleagueId}`),
      ).expect(200);
    });
  });

  describe('B31: no staff-created time logs / attendance history', () => {
    it('Employee POST /time-tracking 403s, even for their own assignment', async () => {
      await as(employeeToken)(request(server()).post('/time-tracking'))
        .send({ assignmentId: ownAssignmentId, employeeId, multiplier: 1 })
        .expect(403);
    });

    it('Employee POST /attendance-history 403s', async () => {
      await as(employeeToken)(request(server()).post('/attendance-history'))
        .send({ assignmentId: ownAssignmentId, action: 'MANAGER_ADJUST' })
        .expect(403);
    });

    it('Manager may create a VERIFIED time log with a multiplier', async () => {
      const res = await as(managerToken)(
        request(server()).post('/time-tracking'),
      )
        .send({
          assignmentId: colleagueAssignmentId,
          employeeId: colleagueId,
          status: 'VERIFIED',
          multiplier: 1.5,
        })
        .expect(201);
      expect(res.body.status).toBe('VERIFIED');
    });

    it("400s a time log whose employee doesn't own the assignment", async () => {
      await as(managerToken)(request(server()).post('/time-tracking'))
        .send({
          assignmentId: colleagueAssignmentId,
          employeeId,
          multiplier: 1,
        })
        .expect(400);
    });

    it('Manager of another branch may not record MANAGER_ADJUST', async () => {
      await as(otherManagerToken)(request(server()).post('/attendance-history'))
        .send({ assignmentId: colleagueAssignmentId, action: 'MANAGER_ADJUST' })
        .expect(403);
    });

    it('Manager of the branch may record MANAGER_ADJUST', async () => {
      await as(managerToken)(request(server()).post('/attendance-history'))
        .send({ assignmentId: colleagueAssignmentId, action: 'MANAGER_ADJUST' })
        .expect(201);
    });
  });

  describe('B36: staff leave requests are filed PENDING', () => {
    const leave = (status?: string) => ({
      assignmentId: ownAssignmentId,
      absenceEmployeeId: employeeId,
      // Staff do not pick a replacement (D9, optional-leave-replacement).
      ...(status ? { status } : {}),
    });

    it('Employee filing an APPROVED leave 403s', async () => {
      await as(employeeToken)(request(server()).post('/leave-requests'))
        .send(leave('APPROVED'))
        .expect(403);
    });

    it("Employee filing leave on a colleague's shift gets 400", async () => {
      await as(employeeToken)(request(server()).post('/leave-requests'))
        .send({ ...leave(), assignmentId: colleagueAssignmentId })
        .expect(400);
    });

    it('Employee filing without status gets PENDING', async () => {
      const res = await as(employeeToken)(
        request(server()).post('/leave-requests'),
      )
        .send(leave())
        .expect(201);
      expect(res.body.status).toBe('PENDING');
    });
  });

  describe('B32: tasks completed only as self', () => {
    it("Employee completing in a colleague's name 403s", async () => {
      await as(employeeToken)(
        request(server()).post(`/tasks/${taskId}/complete`),
      )
        .send({ completedByEmployeeId: colleagueId })
        .expect(403);
    });

    it('Employee completes as self (field omitted)', async () => {
      const res = await as(employeeToken)(
        request(server()).post(`/tasks/${taskId}/complete`),
      )
        .send({})
        .expect(201);
      expect(res.body.completedByEmployeeId).toBe(employeeId);
    });

    it("Manager of another branch may not complete on a colleague's behalf", async () => {
      await as(otherManagerToken)(
        request(server()).post(`/tasks/${taskId}/complete`),
      )
        .send({ completedByEmployeeId: colleagueId })
        .expect(403);
    });

    it("Manager of the branch completes on a colleague's behalf", async () => {
      const res = await as(managerToken)(
        request(server()).post(`/tasks/${taskId}/complete`),
      )
        .send({ completedByEmployeeId: colleagueId })
        .expect(201);
      expect(res.body.completedByEmployeeId).toBe(colleagueId);
    });
  });
});
