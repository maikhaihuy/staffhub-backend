import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@modules/prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { CreateBranchScheduleConfigDto } from './dto/create-branch-schedule-config.dto';
import { UpdateBranchScheduleConfigDto } from './dto/update-branch-schedule-config.dto';
import { BranchScheduleConfigResponseDto } from './dto/branch-schedule-config-response.dto';
import { branchScheduleConfigInclude } from './branch-schedule-config.types';
import { BranchScheduleConfigMapper } from './branch-schedule-config.mapper';
import type { AppAbility } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import {
  assertCanWrite,
  foundOr404,
  inScope,
} from '@modules/casl/scoped-write';

const SUBJECT = 'branch-schedule-configs';

@Injectable()
export class BranchScheduleConfigService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    dto: CreateBranchScheduleConfigDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<BranchScheduleConfigResponseDto> {
    assertCanWrite(ability, 'create', SUBJECT, { branchId: dto.branchId });
    try {
      const config = await this.prisma.branchScheduleConfig.create({
        data: {
          ...dto,
          createdBy: currentUserId,
          updatedBy: currentUserId,
        },
        include: branchScheduleConfigInclude,
      });
      return BranchScheduleConfigMapper.toDto(config);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException(
          `Branch ${dto.branchId} already has a schedule config.`,
        );
      }
      throw error;
    }
  }

  async findAll(
    ability: AppAbility,
  ): Promise<BranchScheduleConfigResponseDto[]> {
    const configs = await this.prisma.branchScheduleConfig.findMany({
      where: {
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: branchScheduleConfigInclude,
      orderBy: { branchId: 'asc' },
    });
    return BranchScheduleConfigMapper.toDtos(configs);
  }

  async findOne(
    id: number,
    ability: AppAbility,
  ): Promise<BranchScheduleConfigResponseDto> {
    const config = await this.prisma.branchScheduleConfig.findFirst({
      where: {
        id,
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: branchScheduleConfigInclude,
    });
    if (!config) {
      throw new NotFoundException(
        `Branch schedule config with ID ${id} not found.`,
      );
    }
    return BranchScheduleConfigMapper.toDto(config);
  }

  async findByBranch(
    branchId: number,
    ability: AppAbility,
  ): Promise<BranchScheduleConfigResponseDto> {
    const config = await this.prisma.branchScheduleConfig.findFirst({
      where: {
        branchId,
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: branchScheduleConfigInclude,
    });
    if (!config) {
      throw new NotFoundException(`Branch ${branchId} has no schedule config.`);
    }
    return BranchScheduleConfigMapper.toDto(config);
  }

  async update(
    id: number,
    dto: UpdateBranchScheduleConfigDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<BranchScheduleConfigResponseDto> {
    await this.findInScope(id, ability, 'update');
    try {
      const config = await this.prisma.branchScheduleConfig.update({
        where: { id },
        data: { ...dto, updatedBy: currentUserId },
        include: branchScheduleConfigInclude,
      });
      return BranchScheduleConfigMapper.toDto(config);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException(
          `Branch schedule config with ID ${id} not found.`,
        );
      }
      throw error;
    }
  }

  async remove(id: number, ability: AppAbility): Promise<void> {
    await this.findInScope(id, ability, 'delete');
    try {
      await this.prisma.branchScheduleConfig.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException(
          `Branch schedule config with ID ${id} not found.`,
        );
      }
      throw error;
    }
  }

  private async findInScope(
    id: number,
    ability: AppAbility,
    action: 'update' | 'delete',
  ) {
    return foundOr404(
      await this.prisma.branchScheduleConfig.findFirst({
        where: inScope(id, ability, action, SUBJECT),
      }),
      `Branch schedule config with ID ${id} not found.`,
    );
  }
}
