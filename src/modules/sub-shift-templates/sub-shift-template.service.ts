import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ShiftStatus } from '@prisma/client';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CreateSubShiftTemplateDto } from './dto/create-sub-shift-template.dto';
import { UpdateSubShiftTemplateDto } from './dto/update-sub-shift-template.dto';
import { SubShiftTemplateResponseDto } from './dto/sub-shift-template-response.dto';
import { SubShiftTemplateMapper } from './sub-shift-template.mapper';
import { subShiftTemplateInclude } from './sub-shift-template.types';
import type { AppAbility } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { assertCanWrite, inScope } from '@modules/casl/scoped-write';
import {
  assertHeadcountWithinCeiling,
  mergeNullable,
} from '@common/helpers/staffing.helper';

const SUBJECT = 'sub-shift-templates';

@Injectable()
export class SubShiftTemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    dto: CreateSubShiftTemplateDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<SubShiftTemplateResponseDto> {
    await this.ensureBranchAndMasterTemplate(
      dto.branchId,
      dto.masterShiftTemplateId,
    );
    assertCanWrite(ability, 'create', SUBJECT, { branchId: dto.branchId });
    this.validateTimeRange(dto.startTime, dto.endTime);
    assertHeadcountWithinCeiling(dto.requiredHeadcount, dto.maxAssignments);

    const template = await this.prisma.subShiftTemplate.create({
      data: {
        branchId: dto.branchId,
        masterShiftTemplateId: dto.masterShiftTemplateId,
        name: dto.name,
        type: dto.type,
        startTime: new Date(dto.startTime),
        endTime: new Date(dto.endTime),
        maxAssignments: dto.maxAssignments,
        requiredHeadcount: dto.requiredHeadcount,
        sortOrder: dto.sortOrder ?? 0,
        status: dto.status ?? ShiftStatus.ACTIVE,
        note: dto.note,
        createdBy: currentUserId,
        updatedBy: currentUserId,
      },
      include: subShiftTemplateInclude,
    });
    return SubShiftTemplateMapper.toDto(template);
  }

  async findAll(
    ability: AppAbility,
    branchId?: number,
    masterShiftTemplateId?: number,
  ): Promise<SubShiftTemplateResponseDto[]> {
    const templates = await this.prisma.subShiftTemplate.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(masterShiftTemplateId ? { masterShiftTemplateId } : {}),
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: subShiftTemplateInclude,
      orderBy: [
        { branchId: 'asc' },
        { sortOrder: 'asc' },
        { startTime: 'asc' },
      ],
    });
    return SubShiftTemplateMapper.toDtos(templates);
  }

  async findOne(
    id: number,
    ability: AppAbility,
  ): Promise<SubShiftTemplateResponseDto> {
    const template = await this.prisma.subShiftTemplate.findFirst({
      where: {
        id,
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: subShiftTemplateInclude,
    });
    if (!template) throw new NotFoundException('Sub shift template not found');
    return SubShiftTemplateMapper.toDto(template);
  }

  private async findExisting(
    id: number,
    ability: AppAbility,
    action: 'update' | 'delete',
  ): Promise<SubShiftTemplateResponseDto> {
    const template = await this.prisma.subShiftTemplate.findFirst({
      where: inScope(id, ability, action, SUBJECT),
      include: subShiftTemplateInclude,
    });
    if (!template) throw new NotFoundException('Sub shift template not found');
    return SubShiftTemplateMapper.toDto(template);
  }

  async update(
    id: number,
    dto: UpdateSubShiftTemplateDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<SubShiftTemplateResponseDto> {
    const existing = await this.findExisting(id, ability, 'update');
    const branchId = dto.branchId ?? existing.branchId;
    const masterShiftTemplateId =
      dto.masterShiftTemplateId ?? existing.masterShiftTemplateId;
    await this.ensureBranchAndMasterTemplate(branchId, masterShiftTemplateId);
    if (branchId !== existing.branchId) {
      assertCanWrite(ability, 'update', SUBJECT, { branchId });
    }

    const startTime = dto.startTime ?? existing.startTime.toISOString();
    const endTime = dto.endTime ?? existing.endTime.toISOString();
    this.validateTimeRange(startTime, endTime);
    assertHeadcountWithinCeiling(
      mergeNullable(dto.requiredHeadcount, existing.requiredHeadcount),
      mergeNullable(dto.maxAssignments, existing.maxAssignments),
    );

    const template = await this.prisma.subShiftTemplate.update({
      where: { id },
      data: {
        ...dto,
        startTime: dto.startTime ? new Date(dto.startTime) : undefined,
        endTime: dto.endTime ? new Date(dto.endTime) : undefined,
        updatedBy: currentUserId,
      },
      include: subShiftTemplateInclude,
    });
    return SubShiftTemplateMapper.toDto(template);
  }

  async remove(id: number, ability: AppAbility) {
    await this.findExisting(id, ability, 'delete');
    await this.prisma.subShiftTemplate.delete({ where: { id } });
    return { message: 'Sub shift template deleted successfully' };
  }

  private async ensureBranchAndMasterTemplate(
    branchId: number,
    masterShiftTemplateId: number,
  ) {
    const template = await this.prisma.masterShiftTemplate.findUnique({
      where: { id: masterShiftTemplateId },
    });
    if (!template) {
      throw new NotFoundException('Master shift template not found');
    }
    if (template.branchId !== branchId) {
      throw new BadRequestException(
        'Sub shift template branch must match master shift template branch',
      );
    }
  }

  private validateTimeRange(startTime: string, endTime: string) {
    if (new Date(startTime) >= new Date(endTime)) {
      throw new BadRequestException('Start time must be before end time');
    }
  }
}
