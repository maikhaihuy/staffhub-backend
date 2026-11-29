import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ShiftStatus, TaskType } from '@prisma/client';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CreateMasterShiftDto } from './dto/create-master-shift.dto';
import { UpdateMasterShiftDto } from './dto/update-master-shift.dto';
import { MasterShiftResponseDto } from './dto/master-shift-response.dto';
import { MasterShiftMapper } from './master-shift.mapper';
import {
  MasterShiftTemplateForGeneration,
  masterShiftInclude,
  masterShiftTemplateGenerationInclude,
} from './master-shift.types';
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
  combineWorkDateAndTime,
  toWorkDate,
} from '@common/helpers/shift-time.helper';

const SUBJECT = 'master-shifts';

@Injectable()
export class MasterShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async create(
    dto: CreateMasterShiftDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<MasterShiftResponseDto> {
    if (dto.masterShiftTemplateId) {
      await this.ensureTemplateMatchesBranch(
        dto.masterShiftTemplateId,
        dto.branchId,
      );
    } else {
      await this.ensureBranch(dto.branchId);
    }
    assertCanWrite(ability, 'create', SUBJECT, { branchId: dto.branchId });
    this.validateTimeRange(dto.startTime, dto.endTime);

    try {
      const shift = await this.prisma.masterShift.create({
        data: {
          branchId: dto.branchId,
          masterShiftTemplateId: dto.masterShiftTemplateId,
          workDate: new Date(dto.workDate),
          title: dto.title,
          startTime: new Date(dto.startTime),
          endTime: new Date(dto.endTime),
          status: dto.status ?? ShiftStatus.ACTIVE,
          note: dto.note,
          createdBy: currentUserId,
          updatedBy: currentUserId,
        },
        include: masterShiftInclude,
      });
      return MasterShiftMapper.toDto(shift);
    } catch (error) {
      this.handleKnownError(error);
      throw error;
    }
  }

  async generateFromTemplate(
    masterShiftTemplateId: number,
    workDate: string,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<MasterShiftResponseDto> {
    const template = await this.prisma.masterShiftTemplate.findUnique({
      where: { id: masterShiftTemplateId },
      include: masterShiftTemplateGenerationInclude,
    });
    if (!template)
      throw new NotFoundException('Master shift template not found');
    assertCanWrite(ability, 'generate', SUBJECT, {
      branchId: template.branchId,
    });

    return this.prisma.$transaction(async (tx) => {
      const masterShiftId = await this.createDayFromTemplate(
        tx,
        template,
        toWorkDate(workDate),
        currentUserId,
      );
      const created = await tx.masterShift.findUnique({
        where: { id: masterShiftId },
        include: masterShiftInclude,
      });
      if (!created) {
        throw new NotFoundException('Master shift not found after creation');
      }
      return MasterShiftMapper.toDto(created);
    });
  }

  /**
   * Create one dated day (master shift, its sub shifts and tasks) from a
   * template inside the caller's transaction. Shared by single-day
   * generation and opening a week. The day starts unpublished (draft).
   * Returns the new master shift's id.
   */
  async createDayFromTemplate(
    tx: Prisma.TransactionClient,
    template: MasterShiftTemplateForGeneration,
    workDate: Date,
    currentUserId: number,
  ): Promise<number> {
    const startTime = combineWorkDateAndTime(workDate, template.startTime);
    const endTime = combineWorkDateAndTime(workDate, template.endTime);

    const masterShift = await tx.masterShift.create({
      data: {
        branchId: template.branchId,
        masterShiftTemplateId: template.id,
        workDate: workDate,
        title: template.name,
        startTime,
        endTime,
        status: ShiftStatus.ACTIVE,
        createdBy: currentUserId,
        updatedBy: currentUserId,
      },
    });

    const subShifts = await Promise.all(
      template.subShiftTemplates.map((subTemplate) =>
        tx.subShift.create({
          data: {
            masterShiftId: masterShift.id,
            subShiftTemplateId: subTemplate.id,
            title: subTemplate.name,
            type: subTemplate.type,
            startTime: combineWorkDateAndTime(workDate, subTemplate.startTime),
            endTime: combineWorkDateAndTime(workDate, subTemplate.endTime),
            maxAssignments: subTemplate.maxAssignments,
            requiredHeadcount: subTemplate.requiredHeadcount,
            status: ShiftStatus.ACTIVE,
            createdBy: currentUserId,
            updatedBy: currentUserId,
          },
        }),
      ),
    );

    await Promise.all(
      template.taskTemplates.map((taskTemplate) => {
        const matchedSubShift =
          taskTemplate.type === TaskType.DEDICATED
            ? subShifts.find(
                (subShift) =>
                  subShift.subShiftTemplateId ===
                  taskTemplate.subShiftTemplateId,
              )
            : undefined;

        return tx.task.create({
          data: {
            taskTemplateId: taskTemplate.id,
            masterShiftId:
              taskTemplate.type === TaskType.DEDICATED
                ? undefined
                : masterShift.id,
            subShiftId: matchedSubShift?.id,
            title: taskTemplate.title,
            description: taskTemplate.description,
            type: taskTemplate.type,
            sortOrder: taskTemplate.sortOrder,
            note: taskTemplate.note,
            createdBy: currentUserId,
            updatedBy: currentUserId,
          },
        });
      }),
    );

    return masterShift.id;
  }

  async findAll(
    ability: AppAbility,
    branchId?: number,
    from?: string,
    to?: string,
  ): Promise<MasterShiftResponseDto[]> {
    const shifts = await this.prisma.masterShift.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(from || to
          ? {
              workDate: {
                ...(from ? { gte: new Date(from) } : {}),
                ...(to ? { lte: new Date(to) } : {}),
              },
            }
          : {}),
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: masterShiftInclude,
      orderBy: [{ workDate: 'asc' }, { startTime: 'asc' }],
    });
    return MasterShiftMapper.toDtos(shifts);
  }

  async findOne(
    id: number,
    ability: AppAbility,
  ): Promise<MasterShiftResponseDto> {
    const shift = await this.prisma.masterShift.findFirst({
      where: {
        id,
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: masterShiftInclude,
    });
    if (!shift) throw new NotFoundException('Master shift not found');
    return MasterShiftMapper.toDto(shift);
  }

  private async findExisting(
    id: number,
    ability: AppAbility,
    action: 'update' | 'delete',
  ): Promise<MasterShiftResponseDto> {
    const shift = await this.prisma.masterShift.findFirst({
      where: inScope(id, ability, action, SUBJECT),
      include: masterShiftInclude,
    });
    if (!shift) throw new NotFoundException('Master shift not found');
    return MasterShiftMapper.toDto(shift);
  }

  async update(
    id: number,
    dto: UpdateMasterShiftDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<MasterShiftResponseDto> {
    const existing = await this.findExisting(id, ability, 'update');
    const branchId = dto.branchId ?? existing.branchId;
    if (dto.masterShiftTemplateId) {
      await this.ensureTemplateMatchesBranch(
        dto.masterShiftTemplateId,
        branchId,
      );
    } else if (dto.branchId) {
      await this.ensureBranch(dto.branchId);
    }
    if (branchId !== existing.branchId) {
      assertCanWrite(ability, 'update', SUBJECT, { branchId });
    }
    this.validateTimeRange(
      dto.startTime ?? existing.startTime.toISOString(),
      dto.endTime ?? existing.endTime.toISOString(),
    );

    const shift = await this.prisma.masterShift.update({
      where: { id },
      data: {
        ...dto,
        workDate: dto.workDate ? new Date(dto.workDate) : undefined,
        startTime: dto.startTime ? new Date(dto.startTime) : undefined,
        endTime: dto.endTime ? new Date(dto.endTime) : undefined,
        updatedBy: currentUserId,
      },
      include: masterShiftInclude,
    });
    return MasterShiftMapper.toDto(shift);
  }

  async remove(id: number, ability: AppAbility) {
    await this.findExisting(id, ability, 'delete');
    await this.prisma.masterShift.delete({ where: { id } });
    return { message: 'Master shift deleted successfully' };
  }

  /**
   * Close (Đóng cửa) or reopen a whole day. Closing is rejected while any of
   * its khung has an assignment; reopening always succeeds. Audited.
   */
  async setClosed(
    id: number,
    isClosed: boolean,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<MasterShiftResponseDto> {
    const existing = foundOr404(
      await this.prisma.masterShift.findFirst({
        where: inScope(id, ability, 'update', SUBJECT),
        include: masterShiftInclude,
      }),
      'Master shift not found',
    );
    if (existing.isClosed === isClosed)
      return MasterShiftMapper.toDto(existing);

    return this.prisma.$transaction(async (tx) => {
      if (isClosed) {
        const staffed = await tx.assignment.count({
          where: { subShift: { masterShiftId: id } },
        });
        if (staffed > 0) throw new ConflictException(CLOSE_STAFFED_MESSAGE);
      }
      const updated = await tx.masterShift.update({
        where: { id },
        data: { isClosed, updatedBy: currentUserId },
        include: masterShiftInclude,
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
      return MasterShiftMapper.toDto(updated);
    });
  }

  private async ensureBranch(branchId: number) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
    });
    if (!branch) throw new NotFoundException('Branch not found');
  }

  private async ensureTemplateMatchesBranch(
    templateId: number,
    branchId: number,
  ) {
    const template = await this.prisma.masterShiftTemplate.findUnique({
      where: { id: templateId },
    });
    if (!template)
      throw new NotFoundException('Master shift template not found');
    if (template.branchId !== branchId) {
      throw new BadRequestException(
        'Master shift branch must match template branch',
      );
    }
  }

  private validateTimeRange(startTime: string, endTime: string) {
    if (new Date(startTime) >= new Date(endTime)) {
      throw new BadRequestException('Start time must be before end time');
    }
  }

  private handleKnownError(error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new BadRequestException(
        'Master shift with this branch, date, and title already exists',
      );
    }
  }
}
