/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import {
  PayPeriodStatus,
  SubShiftType,
  TaskType,
  TimeLogStatus,
} from '@prisma/client';
import { AppModule } from './../src/app.module';
import { PrismaService } from '@modules/prisma/prisma.service';

/**
 * End-to-end coverage for scope-manager-writes-to-managed-branches: a Manager
 * of branch A cannot create (403) or update/delete (404) branch B's
 * scheduling rows, assignments, employees or payroll bonus, while the same
 * calls work for branch A and for Admin.
 *
 * Requires DATABASE_URL to point at a reachable, seeded database.
 */
describe('Manager write scoping (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let managerToken: string;
  let managerUserId: number;

  let branchA: number;
  let branchB: number;
  const b: Record<string, number> = {};
  const createdEmployeeIds: number[] = [];

  const server = () => app.getHttpServer();
  const asManager = (r: request.Test) =>
    r.set('Authorization', `Bearer ${managerToken}`);
  const asAdmin = (r: request.Test) =>
    r.set('Authorization', `Bearer ${adminToken}`);
  const wall = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00.000Z`);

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

    const admin = await request(server())
      .post('/auth/login')
      .send({ username: 'settings', password: 'ChangeMe!123' });
    adminToken = admin.body.accessToken as string;

    const stamp = Date.now().toString();
    const mkBranch = (tag: string) =>
      prisma.branch.create({
        data: {
          name: `E2E Write Scope ${tag} ${stamp}`,
          abbreviation: `WS${tag}${stamp.slice(-6)}`,
          address: 'n/a',
          createdBy: 1,
          updatedBy: 1,
        },
      });
    branchA = (await mkBranch('A')).id;
    branchB = (await mkBranch('B')).id;

    // Branch B fixtures, created directly (admin-side data).
    const tpl = await prisma.masterShiftTemplate.create({
      data: {
        branchId: branchB,
        name: 'Ngày',
        startTime: wall('08:00'),
        endTime: wall('21:30'),
        createdBy: 1,
        updatedBy: 1,
      },
    });
    b.masterTemplate = tpl.id;
    b.subTemplate = (
      await prisma.subShiftTemplate.create({
        data: {
          branchId: branchB,
          masterShiftTemplateId: tpl.id,
          name: 'Sáng',
          type: SubShiftType.MAIN,
          startTime: wall('08:00'),
          endTime: wall('12:00'),
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;
    b.taskTemplate = (
      await prisma.taskTemplate.create({
        data: {
          branchId: branchB,
          masterShiftTemplateId: tpl.id,
          title: 'Mở quán',
          type: TaskType.SHARED_MANDATORY,
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;
    const ms = await prisma.masterShift.create({
      data: {
        branchId: branchB,
        workDate: new Date('2026-12-07'),
        title: 'Ngày',
        startTime: new Date('2026-12-07T08:00:00Z'),
        endTime: new Date('2026-12-07T21:30:00Z'),
        createdBy: 1,
        updatedBy: 1,
      },
    });
    b.masterShift = ms.id;
    const ss = await prisma.subShift.create({
      data: {
        masterShiftId: ms.id,
        title: 'Sáng',
        type: SubShiftType.MAIN,
        startTime: new Date('2026-12-07T08:00:00Z'),
        endTime: new Date('2026-12-07T12:00:00Z'),
        createdBy: 1,
        updatedBy: 1,
      },
    });
    b.subShift = ss.id;
    b.task = (
      await prisma.task.create({
        data: {
          masterShiftId: ms.id,
          title: 'Mở quán',
          type: TaskType.SHARED_MANDATORY,
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;
    b.config = (
      await prisma.branchScheduleConfig.create({
        data: { branchId: branchB, createdBy: 1, updatedBy: 1 },
      })
    ).id;

    const empB = await prisma.employee.create({
      data: {
        fullName: 'E2E Write Scope Employee B',
        phoneNumber: `0906${stamp.slice(-6)}`,
        createdBy: 1,
        updatedBy: 1,
        employeeBranches: { create: [{ branchId: branchB, isPrimary: true }] },
      },
    });
    b.employee = empB.id;
    const asg = await prisma.assignment.create({
      data: {
        employeeId: empB.id,
        subShiftId: ss.id,
        createdBy: 1,
        updatedBy: 1,
      },
    });
    b.assignment = asg.id;
    const timeLog = await prisma.timeLog.create({
      data: {
        assignmentId: asg.id,
        employeeId: empB.id,
        actualStartTime: new Date('2026-12-07T08:00:00Z'),
        actualEndTime: new Date('2026-12-07T12:00:00Z'),
        multiplier: 1,
        status: TimeLogStatus.VERIFIED,
        createdBy: 1,
        updatedBy: 1,
      },
    });
    const period = await prisma.payPeriod.create({
      data: {
        startDate: new Date('2026-12-01'),
        endDate: new Date('2026-12-31'),
        status: PayPeriodStatus.OPEN,
        createdBy: 1,
        updatedBy: 1,
      },
    });
    b.payPeriod = period.id;
    b.payrollEntry = (
      await prisma.payrollEntry.create({
        data: {
          timeLogId: timeLog.id,
          employeeId: empB.id,
          payPeriodId: period.id,
          payDate: new Date('2026-12-31'),
          workDate: new Date('2026-12-07'),
          calculatedAt: new Date(),
          calculatedBy: 1,
          totalPay: 100000,
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;

    // Manager of branch A only.
    const rolesRes = await asAdmin(request(server()).get('/roles')).expect(200);
    const managerRoleId = (
      rolesRes.body as { id: number; name: string }[]
    ).find((r) => r.name === 'Manager')!.id;
    const managerPassword = 'E2EWriteScopeManager!123';
    const managerPhone = `0907${stamp.slice(-6)}`;
    const managerRes = await asAdmin(request(server()).post('/users'))
      .send({
        phoneNumber: managerPhone,
        fullName: 'E2E Write Scope Manager',
        status: 'ACTIVE',
        roleIds: [managerRoleId],
        password: managerPassword,
      })
      .expect(201);
    managerUserId = managerRes.body.id as number;
    const login = await request(server())
      .post('/auth/login')
      .send({ username: managerPhone, password: managerPassword })
      .expect(200);
    managerToken = login.body.accessToken as string;
    await asAdmin(
      request(server()).post(`/users/${managerUserId}/manager-branches`),
    )
      .send({ branchIds: [branchA] })
      .expect(201);
  });

  afterAll(async () => {
    if (managerUserId) {
      await asAdmin(request(server()).delete(`/users/${managerUserId}`)).catch(
        () => {},
      );
    }
    for (const id of createdEmployeeIds) {
      await asAdmin(request(server()).delete(`/employees/${id}`)).catch(
        () => {},
      );
    }
    if (b.payrollEntry) {
      await prisma.payrollEntry
        .delete({ where: { id: b.payrollEntry } })
        .catch(() => {});
    }
    if (b.payPeriod) {
      await prisma.payPeriod
        .delete({ where: { id: b.payPeriod } })
        .catch(() => {});
    }
    if (b.employee) {
      await prisma.employee
        .delete({ where: { id: b.employee } })
        .catch(() => {});
    }
    for (const id of [branchA, branchB]) {
      if (id) await prisma.branch.delete({ where: { id } }).catch(() => {});
    }
    await app?.close();
  });

  describe('creates in an unmanaged branch are 403', () => {
    it.each([
      [
        'master-shift-templates',
        () => ({
          branchId: branchB,
          name: 'X',
          startTime: '1970-01-01T08:00:00.000Z',
          endTime: '1970-01-01T12:00:00.000Z',
        }),
      ],
      [
        'sub-shift-templates',
        () => ({
          branchId: branchB,
          masterShiftTemplateId: b.masterTemplate,
          name: 'X',
          type: 'MAIN',
          startTime: '1970-01-01T12:00:00.000Z',
          endTime: '1970-01-01T16:00:00.000Z',
        }),
      ],
      [
        'master-shifts',
        () => ({
          branchId: branchB,
          workDate: '2026-12-08',
          title: 'X',
          startTime: '2026-12-08T08:00:00.000Z',
          endTime: '2026-12-08T21:30:00.000Z',
        }),
      ],
      [
        'sub-shifts',
        () => ({
          masterShiftId: b.masterShift,
          title: 'X',
          type: 'MAIN',
          startTime: '2026-12-07T12:00:00.000Z',
          endTime: '2026-12-07T16:00:00.000Z',
        }),
      ],
      [
        'tasks',
        () => ({
          masterShiftId: b.masterShift,
          title: 'X',
          type: 'SHARED_MANDATORY',
        }),
      ],
      [
        'assignments',
        () => ({ employeeId: b.employee, subShiftId: b.subShift }),
      ],
      [
        'employees',
        () => ({
          fullName: 'X',
          phoneNumber: `0908${Date.now().toString().slice(-6)}`,
          branchIds: [branchA, branchB],
          primaryBranchId: branchA,
        }),
      ],
    ])('%s', async (path, payload) => {
      await asManager(request(server()).post(`/${path}`))
        .send(payload())
        .expect(403);
    });

    it('generate from another branch template', async () => {
      await asManager(request(server()).post('/master-shifts/generate'))
        .send({
          masterShiftTemplateId: b.masterTemplate,
          workDate: '2026-12-09',
        })
        .expect(403);
    });
  });

  describe("updates and deletes of another branch's rows are 404", () => {
    it.each([
      ['master-shift-templates', 'masterTemplate', { name: 'Y' }],
      ['sub-shift-templates', 'subTemplate', { name: 'Y' }],
      ['task-templates', 'taskTemplate', { title: 'Y' }],
      ['master-shifts', 'masterShift', { title: 'Y' }],
      ['sub-shifts', 'subShift', { title: 'Y' }],
      ['tasks', 'task', { title: 'Y' }],
      ['assignments', 'assignment', { note: 'Y' }],
      ['branch-schedule-configs', 'config', { maxKhungPerDay: 2 }],
    ])('%s', async (path, key, patch) => {
      await asManager(request(server()).patch(`/${path}/${b[key]}`))
        .send(patch)
        .expect(404);
      await asManager(request(server()).delete(`/${path}/${b[key]}`)).expect(
        404,
      );
    });

    it('employees (update only — managers cannot delete employees)', async () => {
      await asManager(request(server()).patch(`/employees/${b.employee}`))
        .send({ fullName: 'Y' })
        .expect(404);
    });

    it('payroll bonus', async () => {
      await asManager(
        request(server()).patch(`/payroll-entries/${b.payrollEntry}/bonus`),
      )
        .send({ bonus: 20000 })
        .expect(404);
    });
  });

  describe('the same writes work in a managed branch and for admin', () => {
    it('manager creates a template and an employee in branch A', async () => {
      await asManager(request(server()).post('/master-shift-templates'))
        .send({
          branchId: branchA,
          name: 'Ngày',
          startTime: '1970-01-01T08:00:00.000Z',
          endTime: '1970-01-01T21:30:00.000Z',
        })
        .expect(201);
      const emp = await asManager(request(server()).post('/employees'))
        .send({
          fullName: 'E2E Write Scope Employee A',
          phoneNumber: `0909${Date.now().toString().slice(-6)}`,
          branchIds: [branchA],
          primaryBranchId: branchA,
        })
        .expect(201);
      createdEmployeeIds.push(emp.body.id as number);
    });

    it("admin can still edit branch B's rows", async () => {
      await asAdmin(request(server()).patch(`/tasks/${b.task}`))
        .send({ title: 'Mở quán (admin)' })
        .expect(200);
      await asAdmin(
        request(server()).patch(`/payroll-entries/${b.payrollEntry}/bonus`),
      )
        .send({ bonus: 20000 })
        .expect(200);
    });
  });
});
