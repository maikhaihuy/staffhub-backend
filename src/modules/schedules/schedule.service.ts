import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ShiftStatus } from '@prisma/client';
import { PrismaService } from '@modules/prisma/prisma.service';
import type { AppAbility } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { assertCanWrite } from '@modules/casl/scoped-write';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { MasterShiftsService } from '@modules/master-shifts/master-shift.service';
import {
  MasterShiftTemplateForGeneration,
  masterShiftTemplateGenerationInclude,
} from '@modules/master-shifts/master-shift.types';
import { toWorkDate } from '@common/helpers/shift-time.helper';
import {
  isRegistrationClosed,
  parseWeekStart,
  registrationDeadline,
  weekDates,
} from '@common/helpers/schedule.helper';
import { OpenWeekDto } from './dto/open-week.dto';
import { WeekScheduleResponseDto } from './dto/week-schedule-response.dto';
import { ScheduleMapper } from './schedule.mapper';
import { weekMasterShiftInclude } from './schedule.types';

const MASTER_SHIFTS = 'master-shifts';
/** Audit subject for week-level actions (entityId = branch id). */
export const SCHEDULE_WEEKS_SUBJECT = 'schedule-weeks';

/** Seven days of master shift + sub shift + task inserts; generous headroom. */
const OPEN_WEEK_TX_TIMEOUT_MS = 20_000;

@Injectable()
export class SchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly masterShiftsService: MasterShiftsService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  /**
   * Open a week (Nháp): create every missing day Monday..Sunday from the
   * branch's template, atomically. Dates that already have any master shift
   * are skipped, so the call is idempotent.
   */
  async openWeek(
    dto: OpenWeekDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<WeekScheduleResponseDto> {
    const weekStart = parseWeekStart(dto.weekStart);
    await this.ensureBranch(dto.branchId);
    assertCanWrite(ability, 'generate', MASTER_SHIFTS, {
      branchId: dto.branchId,
    });
    const template = await this.resolveTemplate(
      dto.branchId,
      dto.masterShiftTemplateId,
    );
    const dates = weekDates(weekStart);

    try {
      await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.masterShift.findMany({
            where: {
              branchId: dto.branchId,
              workDate: { gte: dates[0], lte: dates[6] },
            },
            select: { workDate: true },
          });
          const taken = new Set(
            existing.map((row) => toWorkDate(row.workDate).getTime()),
          );
          for (const date of dates) {
            if (taken.has(date.getTime())) continue;
            await this.masterShiftsService.createDayFromTemplate(
              tx,
              template,
              date,
              currentUserId,
            );
          }
        },
        { timeout: OPEN_WEEK_TX_TIMEOUT_MS },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Tuần đang được mở, vui lòng thử lại');
      }
      throw error;
    }

    return this.readWeek(dto.branchId, weekStart, ability);
  }

  /** Planning view of one branch week (Manager/Admin). */
  async getWeek(
    weekStartInput: string,
    branchId: number,
    ability: AppAbility,
  ): Promise<WeekScheduleResponseDto> {
    const weekStart = parseWeekStart(weekStartInput);
    await this.ensureBranch(branchId);
    assertCanWrite(ability, 'generate', MASTER_SHIFTS, { branchId });
    return this.readWeek(branchId, weekStart, ability);
  }

  /**
   * Publish (Đã chốt): stamp one timestamp on every still-unpublished day of
   * the week. Already published days keep theirs; nothing to publish is a
   * no-op without an audit row. There is no unpublish.
   */
  async publishWeek(
    weekStartInput: string,
    branchId: number,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<WeekScheduleResponseDto> {
    const weekStart = parseWeekStart(weekStartInput);
    await this.ensureBranch(branchId);
    assertCanWrite(ability, 'publish', MASTER_SHIFTS, { branchId });
    const dates = weekDates(weekStart);

    await this.prisma.$transaction(async (tx) => {
      const days = await tx.masterShift.findMany({
        where: { branchId, workDate: { gte: dates[0], lte: dates[6] } },
        select: { id: true, publishedAt: true },
        orderBy: [{ workDate: 'asc' }, { startTime: 'asc' }],
      });
      if (days.length === 0) {
        throw new NotFoundException('Tuần này chưa được mở');
      }
      const ids = days.filter((d) => d.publishedAt === null).map((d) => d.id);
      if (ids.length === 0) return;

      const publishedAt = new Date();
      await tx.masterShift.updateMany({
        where: { id: { in: ids }, publishedAt: null },
        data: { publishedAt, updatedBy: currentUserId },
      });
      // Audit exactly the days this call stamped: a concurrent publish may
      // have stamped some of `ids` first.
      const stamped = (
        await tx.masterShift.findMany({
          where: { id: { in: ids }, publishedAt },
          select: { id: true },
          orderBy: [{ workDate: 'asc' }, { startTime: 'asc' }],
        })
      ).map((d) => d.id);
      if (stamped.length === 0) return;
      await this.auditLogsService.record(
        {
          actorId: currentUserId,
          action: 'publish',
          subject: SCHEDULE_WEEKS_SUBJECT,
          entityId: branchId,
          after: {
            weekStart: weekStart.toISOString().slice(0, 10),
            masterShiftIds: stamped,
            publishedAt: publishedAt.toISOString(),
          },
        },
        tx,
      );
    });

    return this.readWeek(branchId, weekStart, ability);
  }

  private async readWeek(
    branchId: number,
    weekStart: Date,
    ability: AppAbility,
  ): Promise<WeekScheduleResponseDto> {
    const dates = weekDates(weekStart);
    const [config, shifts] = await Promise.all([
      this.prisma.branchScheduleConfig.findUnique({ where: { branchId } }),
      this.prisma.masterShift.findMany({
        where: { branchId, workDate: { gte: dates[0], lte: dates[6] } },
        include: weekMasterShiftInclude(
          accessibleWhere(ability, 'read', 'assignments'),
          accessibleWhere(ability, 'read', 'availability'),
        ),
        orderBy: [{ workDate: 'asc' }, { startTime: 'asc' }],
      }),
    ]);
    const closeHours = config?.availabilityCloseHoursBefore;

    return ScheduleMapper.toWeekDto(
      {
        branchId,
        weekStart: dates[0],
        weekEnd: dates[6],
        registrationDeadline: registrationDeadline(weekStart, closeHours),
        registrationClosed: isRegistrationClosed(weekStart, closeHours),
      },
      shifts,
    );
  }

  private async resolveTemplate(
    branchId: number,
    templateId?: number,
  ): Promise<MasterShiftTemplateForGeneration> {
    if (templateId !== undefined) {
      const template = await this.prisma.masterShiftTemplate.findUnique({
        where: { id: templateId },
        include: masterShiftTemplateGenerationInclude,
      });
      if (!template) {
        throw new NotFoundException('Master shift template not found');
      }
      if (template.branchId !== branchId) {
        throw new BadRequestException('Mẫu ca không thuộc chi nhánh này');
      }
      return template;
    }

    const templates = await this.prisma.masterShiftTemplate.findMany({
      where: { branchId, status: ShiftStatus.ACTIVE },
      include: masterShiftTemplateGenerationInclude,
      take: 2,
    });
    if (templates.length === 0) {
      throw new BadRequestException('Chi nhánh chưa có mẫu ca đang hoạt động');
    }
    if (templates.length > 1) {
      throw new BadRequestException(
        'Chi nhánh có nhiều mẫu ca, hãy chọn masterShiftTemplateId',
      );
    }
    return templates[0];
  }

  private async ensureBranch(branchId: number) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
    });
    if (!branch) throw new NotFoundException('Branch not found');
  }
}
