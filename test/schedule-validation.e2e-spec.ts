/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { PrismaService } from '@modules/prisma/prisma.service';
import { SubShiftType } from '@prisma/client';

/**
 * End-to-end coverage for schedule-rule-validation (P3):
 * `GET /schedules/weeks/:weekStart/validation?branchId=`.
 *
 * Requires DATABASE_URL to point at a reachable, seeded database.
 */
const WEEK = '2030-09-23'; // Monday
const UNOPENED_WEEK = '2030-09-30'; // Monday, no master shift

describe('Schedule rule validation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let managerToken: string;
  let managerUserId: number;
  let employeeId: number;
  let branchId: number;
  let otherBranchId: number;
  let sangId: number;

  const server = () => app.getHttpServer();
  const asAdmin = (req: request.Test) =>
    req.set('Authorization', `Bearer ${adminToken}`);
  const asManager = (req: request.Test) =>
    req.set('Authorization', `Bearer ${managerToken}`);
  const validation = (week: string, branch: number) =>
    request(server()).get(
      `/schedules/weeks/${week}/validation?branchId=${branch}`,
    );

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
      .send({ username: 'settings', password: 'ChangeMe!123' })
      .expect(200);
    adminToken = admin.body.accessToken as string;
    employeeId = (
      await prisma.employee.findUniqueOrThrow({
        where: { phoneNumber: '0900000001' },
      })
    ).id;

    const stamp = Date.now().toString().slice(-6);
    const branch = (label: string) =>
      prisma.branch.create({
        data: {
          name: `E2E P3 ${label} ${stamp}`,
          abbreviation: `P3${label[0]}${stamp}`,
          address: 'n/a',
          createdBy: 1,
          updatedBy: 1,
        },
      });
    branchId = (await branch('Own')).id;
    otherBranchId = (await branch('Other')).id;

    // Monday of WEEK: one day, Sáng 08:00–12:00 needing 2 people, with the
    // dev employee assigned without registering.
    const masterShift = await prisma.masterShift.create({
      data: {
        branchId,
        workDate: new Date(WEEK),
        title: 'E2E P3 Ngày',
        startTime: new Date(`${WEEK}T08:00:00Z`),
        endTime: new Date(`${WEEK}T21:30:00Z`),
        createdBy: 1,
        updatedBy: 1,
      },
    });
    sangId = (
      await prisma.subShift.create({
        data: {
          masterShiftId: masterShift.id,
          title: 'Sáng',
          type: SubShiftType.MAIN,
          startTime: new Date(`${WEEK}T08:00:00Z`),
          endTime: new Date(`${WEEK}T12:00:00Z`),
          requiredHeadcount: 2,
          createdBy: 1,
          updatedBy: 1,
        },
      })
    ).id;
    await prisma.assignment.create({
      data: { employeeId, subShiftId: sangId, createdBy: 1, updatedBy: 1 },
    });

    // Manager of the other branch only.
    const rolesRes = await asAdmin(request(server()).get('/roles')).expect(200);
    const managerRoleId = (
      rolesRes.body as { id: number; name: string }[]
    ).find((r) => r.name === 'Manager')!.id;
    const managerPassword = 'E2EScheduleValidation!123';
    const managerPhone = `0908${stamp}`;
    const managerRes = await asAdmin(request(server()).post('/users'))
      .send({
        phoneNumber: managerPhone,
        fullName: 'E2E P3 Manager',
        status: 'ACTIVE',
        roleIds: [managerRoleId],
        password: managerPassword,
      })
      .expect(201);
    managerUserId = managerRes.body.id as number;
    await asAdmin(
      request(server()).post(`/users/${managerUserId}/manager-branches`),
    )
      .send({ branchIds: [otherBranchId] })
      .expect(201);
    const login = await request(server())
      .post('/auth/login')
      .send({ username: managerPhone, password: managerPassword })
      .expect(200);
    managerToken = login.body.accessToken as string;
  });

  afterAll(async () => {
    if (managerUserId) {
      await asAdmin(request(server()).delete(`/users/${managerUserId}`)).catch(
        () => {},
      );
    }
    // Branch deletion cascades to shifts and assignments.
    for (const id of [branchId, otherBranchId]) {
      if (id) await prisma.branch.delete({ where: { id } }).catch(() => {});
    }
    await app?.close();
  });

  it('returns the week warnings', async () => {
    const res = await asAdmin(validation(WEEK, branchId)).expect(200);

    expect(res.body).toEqual([
      expect.objectContaining({
        level: 'hard',
        code: 'NOT_REGISTERED',
        date: WEEK,
        subShiftId: sangId,
        employeeId,
      }),
      {
        level: 'hard',
        code: 'UNDER_HEADCOUNT',
        date: WEEK,
        subShiftId: sangId,
        from: `${WEEK}T08:00:00.000Z`,
        to: `${WEEK}T12:00:00.000Z`,
        message: 'Thiếu người: Sáng T2 23/09 08:00–12:00 có 1/2',
      },
    ]);
  });

  it('returns [] for a week that was not opened', async () => {
    const res = await asAdmin(validation(UNOPENED_WEEK, branchId)).expect(200);
    expect(res.body).toEqual([]);
  });

  it('400s a weekStart that is not a Monday', async () => {
    await asAdmin(validation('2030-09-24', branchId)).expect(400);
  });

  it('403s a manager of another branch, 200 for their own', async () => {
    await asManager(validation(WEEK, branchId)).expect(403);
    await asManager(validation(WEEK, otherBranchId)).expect(200);
  });

  it('does not block publishing a week with warnings', async () => {
    await asAdmin(
      request(server()).post(
        `/schedules/weeks/${WEEK}/publish?branchId=${branchId}`,
      ),
    ).expect(200);
    const res = await asAdmin(validation(WEEK, branchId)).expect(200);
    expect(res.body.map((w: { code: string }) => w.code)).toEqual([
      'NOT_REGISTERED',
      'UNDER_HEADCOUNT',
    ]);
  });
});
