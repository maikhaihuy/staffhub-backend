/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { PrismaService } from '@modules/prisma/prisma.service';

/**
 * End-to-end coverage for add-branch-staffing-requirements: coverage
 * requirements are branch-scoped for the seeded Manager role (reads AND
 * writes), readable by Employee, and validated with field-level 400s.
 *
 * Requires DATABASE_URL to point at a reachable, seeded database.
 */
describe('Coverage requirements (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let adminToken: string;
  let employeeToken: string;
  let managerToken: string;
  let managerUserId: number;

  let branchAId: number;
  let branchBId: number;
  let requirementBId: number;

  const body = (branchId: number) => ({
    branchId,
    daysOfWeek: [0],
    startTime: '1970-01-01T10:00:00.000Z',
    endTime: '1970-01-01T16:00:00.000Z',
    minHeadcount: 3,
  });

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

    const admin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'settings', password: 'ChangeMe!123' });
    adminToken = admin.body.accessToken as string;

    const employee = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: '0900000001', password: 'DevLogin!123' });
    employeeToken = employee.body.accessToken as string;

    const stamp = Date.now().toString();
    const branchA = await prisma.branch.create({
      data: {
        name: `E2E Coverage Branch A ${stamp}`,
        abbreviation: `CVA${stamp.slice(-6)}`,
        address: 'n/a',
        createdBy: 1,
        updatedBy: 1,
      },
    });
    branchAId = branchA.id;
    const branchB = await prisma.branch.create({
      data: {
        name: `E2E Coverage Branch B ${stamp}`,
        abbreviation: `CVB${stamp.slice(-6)}`,
        address: 'n/a',
        createdBy: 1,
        updatedBy: 1,
      },
    });
    branchBId = branchB.id;

    const rolesRes = await request(app.getHttpServer())
      .get('/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const managerRoleId = (
      rolesRes.body as { id: number; name: string }[]
    ).find((r) => r.name === 'Manager')!.id;

    const managerPassword = 'E2ECoverageManager!123';
    const managerPhone = `0905${stamp.slice(-6)}`;
    const managerRes = await request(app.getHttpServer())
      .post('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        phoneNumber: managerPhone,
        fullName: 'E2E Coverage Manager',
        status: 'ACTIVE',
        roleIds: [managerRoleId],
        password: managerPassword,
      })
      .expect(201);
    managerUserId = managerRes.body.id as number;

    const managerLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: managerPhone, password: managerPassword })
      .expect(200);
    managerToken = managerLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .post(`/users/${managerUserId}/manager-branches`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ branchIds: [branchAId] })
      .expect(201);

    // Branch B's requirement is created by the admin.
    const created = await request(app.getHttpServer())
      .post('/coverage-requirements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body(branchBId))
      .expect(201);
    requirementBId = created.body.id as number;
  });

  afterAll(async () => {
    if (managerUserId) {
      await request(app.getHttpServer())
        .delete(`/users/${managerUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .catch(() => {});
    }
    // Branch deletion cascades to coverage requirements.
    for (const id of [branchAId, branchBId]) {
      if (id) await prisma.branch.delete({ where: { id } }).catch(() => {});
    }
    await app?.close();
  });

  it('lets a manager create a requirement for a managed branch', async () => {
    const res = await request(app.getHttpServer())
      .post('/coverage-requirements')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ ...body(branchAId), daysOfWeek: [6, 0] })
      .expect(201);
    expect(res.body).toMatchObject({
      branchId: branchAId,
      daysOfWeek: [0, 6],
      minHeadcount: 3,
      startTime: '1970-01-01T10:00:00.000Z',
      endTime: '1970-01-01T16:00:00.000Z',
    });
  });

  it('lists only managed-branch requirements for the manager', async () => {
    const res = await request(app.getHttpServer())
      .get('/coverage-requirements')
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    const branchIds = (res.body as { branchId: number }[]).map(
      (r) => r.branchId,
    );
    expect(branchIds).toContain(branchAId);
    expect(branchIds).not.toContain(branchBId);
  });

  it('403s when the manager creates for an unmanaged branch', async () => {
    await request(app.getHttpServer())
      .post('/coverage-requirements')
      .set('Authorization', `Bearer ${managerToken}`)
      .send(body(branchBId))
      .expect(403);
  });

  it('404s when the manager updates or deletes an unmanaged-branch row', async () => {
    await request(app.getHttpServer())
      .patch(`/coverage-requirements/${requirementBId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ minHeadcount: 4 })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/coverage-requirements/${requirementBId}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(404);
  });

  it('lets an employee read but not write', async () => {
    await request(app.getHttpServer())
      .get(`/coverage-requirements?branchId=${branchBId}`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/coverage-requirements')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send(body(branchBId))
      .expect(403);
  });

  it('returns field-level 400s for invalid input', async () => {
    const window = await request(app.getHttpServer())
      .post('/coverage-requirements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...body(branchBId), endTime: '1970-01-01T09:00:00.000Z' })
      .expect(400);
    expect(JSON.stringify(window.body)).toContain('endTime');

    const days = await request(app.getHttpServer())
      .post('/coverage-requirements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...body(branchBId), daysOfWeek: [], minHeadcount: 0 })
      .expect(400);
    expect(JSON.stringify(days.body)).toContain('daysOfWeek');
    expect(JSON.stringify(days.body)).toContain('minHeadcount');
  });

  it('404s for an unknown branch', async () => {
    await request(app.getHttpServer())
      .post('/coverage-requirements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body(999999))
      .expect(404);
  });
});
