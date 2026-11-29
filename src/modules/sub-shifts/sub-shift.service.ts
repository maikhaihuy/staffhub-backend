import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ShiftStatus } from '@prisma/client';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CreateSubShiftDto } from './dto/create-sub-shift.dto';
import { UpdateSubShiftDto } from './dto/update-sub-shift.dto';
import { SubShiftResponseDto } from './dto/sub-shift-response.dto';
import { SubShiftMapper } from './sub-shift.mapper';
import { subShiftInclude } from './sub-shift.types';
import type { AppAbility } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import {
  assertCanWrite,
  foundOr404,
  inScope,
} from '@modules/casl/scoped-write';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { CLOSE_STAFFED_MESSAGE } from '@common/helpers/schedule.helper';
import {
  assertHeadcountWithinCeiling,
  mergeNullable,
} from '@common/helpers/staffing.helper';

const SUBJECT = 'sub-shifts';

@Injectable()
export class SubShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async create(
    dto: CreateSubShiftDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<SubShiftResponseDto> {
    const masterShift = await this.ensureMasterAndTemplate(
      dto.masterShiftId,
      dto.subShiftTemplateId,
    );
    assertCanWrite(ability, 'create', SUBJECT, {
      masterShift: { branchId: masterShift.branchId },
    });
    this.validateTimeRange(dto.startTime, dto.endTime);
    assertHeadcountWithinCeiling(dto.requiredHeadcount, dto.maxAssignments);

    const subShift = await this.prisma.subShift.create({
      data: {
        masterShiftId: dto.masterShiftId,
        subShiftTemplateId: dto.subShiftTemplateId,
        title: dto.title,
        type: dto.type,
        startTime: new Date(dto.startTime),
        endTime: new Date(dto.endTime),
        maxAssignments: dto.maxAssignments,
        requiredHeadcount: dto.requiredHeadcount,
        status: dto.status ?? ShiftStatus.ACTIVE,
        note: dto.note,
        createdBy: currentUserId,
        updatedBy: currentUserId,
      },
      include: subShiftInclude,
    });
    return SubShiftMapper.toDto(subShift);
  }

  async findAll(
    ability: AppAbility,
    masterShiftId?: number,
  ): Promise<SubShiftResponseDto[]> {
    const subShifts = await this.prisma.subShift.findMany({
      where: {
        ...(masterShiftId ? { masterShiftId } : {}),
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: subShiftInclude,
      orderBy: [{ startTime: 'asc' }],
    });
    return SubShiftMapper.toDtos(subShifts);
  }

  async findOne(id: number, ability: AppAbility): Promise<SubShiftResponseDto> {
    const subShift = await this.prisma.subShift.findFirst({
      where: {
        id,
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: subShiftInclude,
    });
    if (!subShift) throw new NotFoundException('Sub shift not found');
    return SubShiftMapper.toDto(subShift);
  }

  private async findExisting(
    id: number,
    ability: AppAbility,
    action: 'update' | 'delete',
  ): Promise<SubShiftResponseDto> {
    const subShift = await this.prisma.subShift.findFirst({
      where: inScope(id, ability, action, SUBJECT),
      include: subShiftInclude,
    });
    if (!subShift) throw new NotFoundException('Sub shift not found');
    return SubShiftMapper.toDto(subShift);
  }

  async update(
    id: number,
    dto: UpdateSubShiftDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<SubShiftResponseDto> {
    const existing = await this.findExisting(id, ability, 'update');
    const masterShift = await this.ensureMasterAndTemplate(
      dto.masterShiftId ?? existing.masterShiftId,
      dto.subShiftTemplateId ?? existing.subShiftTemplateId ?? undefined,
    );
    if (masterShift.id !== existing.masterShiftId) {
      assertCanWrite(ability, 'update', SUBJECT, {
        masterShift: { branchId: masterShift.branchId },
      });
    }
    this.validateTimeRange(
      dto.startTime ?? existing.startTime.toISOString(),
      dto.endTime ?? existing.endTime.toISOString(),
    );
    assertHeadcountWithinCeiling(
      mergeNullable(dto.requiredHeadcount, existing.requiredHeadcount),
      mergeNullable(dto.maxAssignments, existing.maxAssignments),
    );

    const subShift = await this.prisma.subShift.update({
      where: { id },
      data: {
        ...dto,
        startTime: dto.startTime ? new Date(dto.startTime) : undefined,
        endTime: dto.endTime ? new Date(dto.endTime) : undefined,
        updatedBy: currentUserId,
      },
      include: subShiftInclude,
    });
    return SubShiftMapper.toDto(subShift);
  }

  async remove(id: number, ability: AppAbility) {
    await this.findExisting(id, ability, 'delete');
    await this.prisma.subShift.delete({ where: { id } });
    return { message: 'Sub shift deleted successfully' };
  }

  /**
   * Close (Nghỉ) or reopen one khung. Closing is rejected while the khung has
   * an assignment; reopening always succeeds. The day's own flag is left
   * untouched. Audited.
   */
  async setClosed(
    id: number,
    isClosed: boolean,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<SubShiftResponseDto> {
    const existing = foundOr404(
      await this.prisma.subShift.findFirst({
        where: inScope(id, ability, 'update', SUBJECT),
        include: subShiftInclude,
      }),
      'Sub shift not found',
    );
    if (existing.isClosed === isClosed) return SubShiftMapper.toDto(existing);

    return this.prisma.$transaction(async (tx) => {
      if (isClosed) {
        const staffed = await tx.assignment.count({
          where: { subShiftId: id },
        });
        if (staffed > 0) throw new ConflictException(CLOSE_STAFFED_MESSAGE);
      }
      const updated = await tx.subShift.update({
        where: { id },
        data: { isClosed, updatedBy: currentUserId },
        include: subShiftInclude,
      });
      await this.auditLogsService.record(
        {
          actorId: currentUserId,
          action: isClosed ? 'close' : 'reopen',
          subject: SUBJECT,
          entityId: id,
          before: existing,
          after: updated,
        },
        tx,
      );
      return SubShiftMapper.toDto(updated);
    });
  }

  private async ensureMasterAndTemplate(
    masterShiftId: number,
    subShiftTemplateId?: number,
  ) {
    const masterShift = await this.prisma.masterShift.findUnique({
      where: { id: masterShiftId },
    });
    if (!masterShift) throw new NotFoundException('Master shift not found');
    if (!subShiftTemplateId) return masterShift;

    const template = await this.prisma.subShiftTemplate.findUnique({
      where: { id: subShiftTemplateId },
    });
    if (!template) throw new NotFoundException('Sub shift template not found');
    if (template.branchId !== masterShift.branchId) {
      throw new BadRequestException(
        'Sub shift template branch must match master shift branch',
      );
    }
    return masterShift;
  }

  private validateTimeRange(startTime: string, endTime: string) {
    if (new Date(startTime) >= new Date(endTime)) {
      throw new BadRequestException('Start time must be before end time');
    }
  }
}
