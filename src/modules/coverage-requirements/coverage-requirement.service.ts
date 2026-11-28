import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { subject } from '@casl/ability';
import { PrismaService } from '@modules/prisma/prisma.service';
import type { AppAbility } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { FieldValidationException } from '@common/exceptions/field-validation.exception';
import { CreateCoverageRequirementDto } from './dto/create-coverage-requirement.dto';
import { UpdateCoverageRequirementDto } from './dto/update-coverage-requirement.dto';
import { CoverageRequirementResponseDto } from './dto/coverage-requirement-response.dto';
import { CoverageRequirementMapper } from './coverage-requirement.mapper';
import { coverageRequirementInclude } from './coverage-requirement.types';

const SUBJECT = 'coverage-requirements';

@Injectable()
export class CoverageRequirementsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    dto: CreateCoverageRequirementDto,
    ability: AppAbility,
    currentUserId: number,
  ): Promise<CoverageRequirementResponseDto> {
    await this.ensureBranch(dto.branchId);
    this.assertCan(ability, 'create', dto.branchId);
    const { startTime, endTime } = this.parseWindow(dto.startTime, dto.endTime);

    const row = await this.prisma.coverageRequirement.create({
      data: {
        branchId: dto.branchId,
        daysOfWeek: this.normalizeDays(dto.daysOfWeek),
        startTime,
        endTime,
        minHeadcount: dto.minHeadcount,
        note: dto.note,
        createdBy: currentUserId,
        updatedBy: currentUserId,
      },
      include: coverageRequirementInclude,
    });
    return CoverageRequirementMapper.toDto(row);
  }

  async findAll(
    ability: AppAbility,
    branchId?: number,
  ): Promise<CoverageRequirementResponseDto[]> {
    const rows = await this.prisma.coverageRequirement.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: coverageRequirementInclude,
      orderBy: [{ branchId: 'asc' }, { startTime: 'asc' }],
    });
    return CoverageRequirementMapper.toDtos(rows);
  }

  async findOne(
    id: number,
    ability: AppAbility,
  ): Promise<CoverageRequirementResponseDto> {
    const row = await this.findScoped(id, ability, 'read');
    return CoverageRequirementMapper.toDto(row);
  }

  async update(
    id: number,
    dto: UpdateCoverageRequirementDto,
    ability: AppAbility,
    currentUserId: number,
  ): Promise<CoverageRequirementResponseDto> {
    const existing = await this.findScoped(id, ability, 'update');
    if (dto.branchId !== undefined && dto.branchId !== existing.branchId) {
      await this.ensureBranch(dto.branchId);
      this.assertCan(ability, 'update', dto.branchId);
    }
    const { startTime, endTime } = this.parseWindow(
      dto.startTime ?? existing.startTime.toISOString(),
      dto.endTime ?? existing.endTime.toISOString(),
    );

    const row = await this.prisma.coverageRequirement.update({
      where: { id },
      data: {
        branchId: dto.branchId,
        daysOfWeek:
          dto.daysOfWeek !== undefined
            ? this.normalizeDays(dto.daysOfWeek)
            : undefined,
        startTime: dto.startTime !== undefined ? startTime : undefined,
        endTime: dto.endTime !== undefined ? endTime : undefined,
        minHeadcount: dto.minHeadcount,
        note: dto.note,
        updatedBy: currentUserId,
      },
      include: coverageRequirementInclude,
    });
    return CoverageRequirementMapper.toDto(row);
  }

  async remove(id: number, ability: AppAbility): Promise<void> {
    await this.findScoped(id, ability, 'delete');
    await this.prisma.coverageRequirement.delete({ where: { id } });
  }

  /** Out-of-scope rows are reported as not found (project convention). */
  private async findScoped(
    id: number,
    ability: AppAbility,
    action: 'read' | 'update' | 'delete',
  ) {
    const row = await this.prisma.coverageRequirement.findFirst({
      where: { id, AND: [accessibleWhere(ability, action, SUBJECT)] },
      include: coverageRequirementInclude,
    });
    if (!row) {
      throw new NotFoundException(
        `Coverage requirement with ID ${id} not found.`,
      );
    }
    return row;
  }

  private assertCan(
    ability: AppAbility,
    action: 'create' | 'update',
    branchId: number,
  ) {
    if (!ability.can(action, subject(SUBJECT, { branchId }))) {
      throw new ForbiddenException(
        'You can only manage coverage requirements for branches you manage',
      );
    }
  }

  private async ensureBranch(branchId: number) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
    });
    if (!branch) throw new NotFoundException(`Branch ${branchId} not found.`);
  }

  private normalizeDays(days: number[]): number[] {
    return [...new Set(days)].sort((a, b) => a - b);
  }

  /** Validate a same-day wall-clock window using UTC components only. */
  private parseWindow(start: string, end: string) {
    const startTime = new Date(start);
    const endTime = new Date(end);
    if (Number.isNaN(startTime.getTime())) {
      throw new FieldValidationException(
        'startTime',
        'startTime is not a valid time',
      );
    }
    if (Number.isNaN(endTime.getTime())) {
      throw new FieldValidationException(
        'endTime',
        'endTime is not a valid time',
      );
    }
    const minutes = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();
    if (minutes(startTime) >= minutes(endTime)) {
      throw new FieldValidationException(
        'endTime',
        'endTime must be after startTime on the same day',
      );
    }
    return { startTime, endTime };
  }
}
