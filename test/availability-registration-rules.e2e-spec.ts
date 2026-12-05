/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { PrismaService } from '@modules/prisma/prisma.service';
import { SubShiftType } from '@prisma/client';

/**
 * End-to-end coverage for availability-deadline-and-planned-window (P2b):
 * staff registration rules (deadline, closed khung/day, branch membership,
 * no client-set status) and the assignment planned window.
 *
 * The deadline is exercised without fake timers: an open week far in the
 * future vs. a week whose deadline is long past.
 *
 * Requires DATABASE_URL to point at a reachable, seeded database.
 */
const OPEN_WEEK = '2030-09-16'; // Monday, registration open
const OPEN_DAY_CLOSED = '2030-09-17'; // Tuesday of that week, Đóng cửa
const PAST_WEEK = '2025-01-06'; // Monday, registration long closed

describe('Availability registration rules & planned window (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let employeeToken: string;
  let employeeId: number;

  let ownBranchId: number;
  let otherBranchId: number;
  let sangId: number; // open, own branch, 08:00–12:00
  let toiClosedId: number; // Nghỉ khung, own branch
  let dayClosedKhungId: number; // khung of an Đóng cửa day
  let otherBranchKhungId: number;
  let pastKhungId: number; // own branch, deadline passed
  let truaDraftId: number; // open, own branch, 12:00–16:00, day still Nháp

  const server = () => app.getHttpServer();
  const asEmployee = (req: request.Test) =>
    req.set('Authorization', `Bearer ${employeeToken}`);
  const asAdmin = (req: request.Test) =>
    req.set('Authorization', `Bearer ${adminToken}`);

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
    const employee = await request(server())
      .post('/auth/login')
      .send({ username: '0900000001', password: 'DevLogin!123' })
      .expect(200);
    employeeToken = employee.body.accessToken as string;
    employeeId = (
      await prisma.employee.findUniqueOrThrow({
        where: { phoneNumber: '0900000001' },
      })
    ).id;

    const stamp = Date.now().toString().slice(-6);
    const branch = (label: string) =>
      prisma.branch.create({
        data: {
          name: `E2E P2b ${label} ${stamp}`,
          abbreviation: `P2${label[0]}${stamp}`,
          address: 'n/a',
          createdBy: 1,
          updatedBy: 1,
        },
      });
    ownBranchId = (await branch('Own')).id;
    otherBranchId = (await branch('Other')).id;
    await prisma.employeeBranch.create({
      data: { employeeId, branchId: ownBranchId },
    });

    const khung = async (
      branchId: number,
      date: string,
      opts: {
        title: string;
        from: string;
        to: string;
        closed?: boolean;
        dayClosed?: boolean;
      },
    ) => {
      const masterShift = await prisma.masterShift.create({
        data: {
          branchId,
          workDate: new Date(date),
          title: `E2E P2b ${opts.title}`,
          startTime: new Date(`${date}T${opts.from}:00Z`),
          endTime: new Date(`${date}T${opts.to}:00Z`),
          isClosed: opts.dayClosed ?? false,
          createdBy: 1,
          updatedBy: 1,
        },
      });
      const subShift = await prisma.subShift.create({
        data: {
          masterShiftId: masterShift.id,
          title: opts.title,
          type: SubShiftType.MAIN,
          startTime: new Date(`${date}T${opts.from}:00Z`),
          endTime: new Date(`${date}T${opts.to}:00Z`),
          isClosed: opts.closed ?? false,
          createdBy: 1,
          updatedBy: 1,
        },
      });
      return subShift.id;
    };
    sangId = await khung(ownBranchId, OPEN_WEEK, {
      title: 'Sáng',
      from: '08:00',
      to: '12:00',
    });
    toiClosedId = await khung(ownBranchId, OPEN_WEEK, {
      title: 'Tối',
      from: '16:00',
      to: '21:30',
      closed: true,
    });
    dayClosedKhungId = await khung(ownBranchId, OPEN_DAY_CLOSED, {
      title: 'Sáng',
      from: '08:00',
      to: '12:00',
      dayClosed: true,
    });
    otherBranchKhungId = await khung(otherBranchId, OPEN_WEEK, {
      title: 'Sáng',
      from: '08:00',
      to: '12:00',
    });
    pastKhungId = await khung(ownBranchId, PAST_WEEK, {
      title: 'Sáng',
      from: '08:00',
      to: '12:00',
    });
    truaDraftId = await khung(ownBranchId, OPEN_WEEK, {
      title: 'Trưa',
      from: '12:00',
      to: '16:00',
    });
  }, 60000);

  afterAll(async () => {
    // Branch deletion cascades to shifts, availability, assignments and
    // the employee's branch membership.
    await prisma.employeeBranch
      .deleteMany({ where: { employeeId, branchId: ownBranchId } })
      .catch(() => {});
    for (const id of [ownBranchId, otherBranchId]) {
      if (id) await prisma.branch.delete({ where: { id } }).catch(() => {});
    }
    await app?.close();
  });

  describe('staff registration rules', () => {
    it('400s a body carrying status', async () => {
      await asEmployee(request(server()).post('/availability'))
        .send({ employeeId, subShiftId: sangId, status: 'ASSIGNED' })
        .expect(400);
    });

    it('403s a khung at a branch the employee does not work at', async () => {
      const res = await asEmployee(request(server()).post('/availability'))
        .send({ employeeId, subShiftId: otherBranchKhungId })
        .expect(403);
      expect(res.body.details).toEqual({ code: 'BRANCH_NOT_MEMBER' });
    });

    it.each([
      ['a Nghỉ khung', () => toiClosedId],
      ['a khung of an Đóng cửa day', () => dayClosedKhungId],
    ])('409s registering on %s', async (_label, khungId) => {
      const res = await asEmployee(request(server()).post('/availability'))
        .send({ employeeId, subShiftId: khungId() })
        .expect(409);
      expect(res.body.details).toEqual({ code: 'SHIFT_CLOSED' });
    });

    it('409s registering after the deadline', async () => {
      const res = await asEmployee(request(server()).post('/availability'))
        .send({ employeeId, subShiftId: pastKhungId })
        .expect(409);
      expect(res.body.details).toEqual({ code: 'REGISTRATION_CLOSED' });
      expect(typeof res.body.message).toBe('string');
    });

    it('409s editing or withdrawing an own registration after the deadline; Admin may still remove it', async () => {
      const row = await prisma.availability.create({
        data: {
          employeeId,
          subShiftId: pastKhungId,
          createdBy: 1,
          updatedBy: 1,
        },
      });
      await asEmployee(request(server()).patch(`/availability/${row.id}`))
        .send({ note: 'late edit' })
        .expect(409);
      await asEmployee(
        request(server()).delete(`/availability/${row.id}`),
      ).expect(409);
      await asAdmin(request(server()).delete(`/availability/${row.id}`)).expect(
        200,
      );
    });

    it('400s a PATCH carrying status', async () => {
      const row = await prisma.availability.create({
        data: {
          employeeId,
          subShiftId: dayClosedKhungId,
          createdBy: 1,
          updatedBy: 1,
        },
      });
      await asEmployee(request(server()).patch(`/availability/${row.id}`))
        .send({ status: 'ASSIGNED' })
        .expect(400);
      await prisma.availability.delete({ where: { id: row.id } });
    });

    it('lets the manager side assign after the deadline', async () => {
      await asAdmin(request(server()).post('/assignments'))
        .send({ employeeId, subShiftId: pastKhungId })
        .expect(201);
    });

    it('201s on an open khung of an own branch, created REGISTERED', async () => {
      const res = await asEmployee(request(server()).post('/availability'))
        .send({
          employeeId,
          subShiftId: sangId,
          startTime: `${OPEN_WEEK}T10:00:00.000Z`,
          endTime: `${OPEN_WEEK}T12:00:00.000Z`,
        })
        .expect(201);
      expect(res.body.status).toBe('REGISTERED');
    });
  });

  describe('draft visibility & assigned lock (B22)', () => {
    it('clears a registration window, shows the own draft assignment, locks the registration, and unlocks on unassign', async () => {
      const registered = await asEmployee(
        request(server()).post('/availability'),
      )
        .send({
          employeeId,
          subShiftId: truaDraftId,
          startTime: `${OPEN_WEEK}T13:00:00.000Z`,
          endTime: `${OPEN_WEEK}T15:00:00.000Z`,
        })
        .expect(201);
      const availabilityId = registered.body.id as number;
      const patchOwn = () =>
        asEmployee(request(server()).patch(`/availability/${availabilityId}`));

      // Window: a half-null pair is rejected, null/null clears it.
      await patchOwn()
        .send({ startTime: null, endTime: `${OPEN_WEEK}T15:00:00.000Z` })
        .expect(400);
      const cleared = await patchOwn()
        .send({ startTime: null, endTime: null })
        .expect(200);
      expect(cleared.body.startTime).toBeNull();
      expect(cleared.body.endTime).toBeNull();

      const assignment = await asAdmin(request(server()).post('/assignments'))
        .send({ employeeId, subShiftId: truaDraftId, availabilityId })
        .expect(201);

      // The day is still Nháp: the employee sees their own assignment and
      // the real ASSIGNED status.
      const own = await asEmployee(
        request(server()).get(`/assignments?subShiftId=${truaDraftId}`),
      ).expect(200);
      expect(own.body.map((a: any) => a.id)).toEqual([assignment.body.id]);
      expect(own.body[0].subShift.masterShift.publishedAt).toBeNull();
      const mine = await asEmployee(
        request(server()).get(`/availability/${availabilityId}`),
      ).expect(200);
      expect(mine.body.status).toBe('ASSIGNED');

      // Locked for the employee.
      const patched = await patchOwn().send({ note: 'đổi' }).expect(409);
      expect(patched.body.details).toEqual({ code: 'ALREADY_ASSIGNED' });
      const withdrawn = await asEmployee(
        request(server()).delete(`/availability/${availabilityId}`),
      ).expect(409);
      expect(withdrawn.body.details).toEqual({ code: 'ALREADY_ASSIGNED' });

      // Unassign: the registration is REGISTERED again and can be withdrawn.
      await asAdmin(
        request(server()).delete(`/assignments/${assignment.body.id}`),
      ).expect(200);
      const reset = await prisma.availability.findUniqueOrThrow({
        where: { id: availabilityId },
      });
      expect(reset.status).toBe('REGISTERED');
      await asEmployee(
        request(server()).delete(`/availability/${availabilityId}`),
      ).expect(200);
    });

    it("never shows a colleague's draft assignment", async () => {
      const colleague = await prisma.employee.create({
        data: {
          fullName: 'E2E B22 Colleague',
          phoneNumber: `09${Date.now().toString().slice(-8)}`,
          createdBy: 1,
          updatedBy: 1,
        },
      });
      try {
        await asAdmin(request(server()).post('/assignments'))
          .send({ employeeId: colleague.id, subShiftId: truaDraftId })
          .expect(201);
        const seen = await asEmployee(
          request(server()).get(`/assignments?subShiftId=${truaDraftId}`),
        ).expect(200);
        expect(seen.body).toEqual([]);
      } finally {
        await prisma.assignment.deleteMany({
          where: { employeeId: colleague.id },
        });
        await prisma.employee.delete({ where: { id: colleague.id } });
      }
    });
  });

  describe('assignment planned window', () => {
    it('400s a planned time with an offset instead of Z', async () => {
      await asAdmin(request(server()).post('/assignments'))
        .send({
          employeeId,
          subShiftId: sangId,
          plannedStartTime: `${OPEN_WEEK}T10:00:00+07:00`,
          plannedEndTime: `${OPEN_WEEK}T12:00:00+07:00`,
        })
        .expect(400);
    });

    it('400s a planned window outside the khung', async () => {
      await asAdmin(request(server()).post('/assignments'))
        .send({
          employeeId,
          subShiftId: sangId,
          plannedStartTime: `${OPEN_WEEK}T07:00:00.000Z`,
          plannedEndTime: `${OPEN_WEEK}T12:00:00.000Z`,
        })
        .expect(400);
    });

    it('copies the registered window, shows it in the week payload, and clears it with null/null', async () => {
      // Self-contained: don't rely on the registration made by an earlier test.
      const availability = await prisma.availability.upsert({
        where: { employeeId_subShiftId: { employeeId, subShiftId: sangId } },
        update: {
          startTime: new Date(`${OPEN_WEEK}T10:00:00.000Z`),
          endTime: new Date(`${OPEN_WEEK}T12:00:00.000Z`),
        },
        create: {
          employeeId,
          subShiftId: sangId,
          startTime: new Date(`${OPEN_WEEK}T10:00:00.000Z`),
          endTime: new Date(`${OPEN_WEEK}T12:00:00.000Z`),
          createdBy: 1,
          updatedBy: 1,
        },
      });
      const created = await asAdmin(request(server()).post('/assignments'))
        .send({
          employeeId,
          subShiftId: sangId,
          availabilityId: availability.id,
        })
        .expect(201);
      expect(created.body.plannedStartTime).toBe(`${OPEN_WEEK}T10:00:00.000Z`);
      expect(created.body.plannedEndTime).toBe(`${OPEN_WEEK}T12:00:00.000Z`);

      const week = await asAdmin(
        request(server()).get(
          `/schedules/weeks/${OPEN_WEEK}?branchId=${ownBranchId}`,
        ),
      ).expect(200);
      const entry = week.body.days
        .flatMap((d: any) => d.subShifts)
        .find((k: any) => k.id === sangId)
        .assignments.find((a: any) => a.id === created.body.id);
      expect(entry).toMatchObject({
        plannedStartTime: `${OPEN_WEEK}T10:00:00.000Z`,
        plannedEndTime: `${OPEN_WEEK}T12:00:00.000Z`,
      });

      const cleared = await asAdmin(
        request(server()).patch(`/assignments/${created.body.id}`),
      )
        .send({ plannedStartTime: null, plannedEndTime: null })
        .expect(200);
      expect(cleared.body.plannedStartTime).toBeNull();
      expect(cleared.body.plannedEndTime).toBeNull();
    });
  });
});
