import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CreateAvailabilityDto } from './dto/create-availability.dto';
import { UpdateAvailabilityDto } from './dto/update-availability.dto';
import { AvailabilityResponseDto } from './dto/availability-response.dto';
import { AvailabilityStatus, Prisma } from '@prisma/client';
import { AvailabilityMapper } from './availability.mapper';
import {
  AvailabilityWithEmployee,
  availabilityWithEmployeeInclude,
} from './availability.types';
import { userWithEmployeeInclude } from '@modules/users/user.types';
import { AppAbility } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { subject } from '@casl/ability';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';

const SUBJECT = 'availability';

@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private async getCurrentUserEmployee(currentUserId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: currentUserId },
      include: userWithEmployeeInclude,
    });

    if (!user?.employee) {
      throw new ForbiddenException('User must be associated with an employee');
    }

    return user.employee;
  }

  async create(
    createAvailabilityDto: CreateAvailabilityDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<AvailabilityResponseDto> {
    const employee = await this.getCurrentUserEmployee(currentUserId);

    if (createAvailabilityDto.employeeId !== employee.id) {
      throw new ForbiddenException(
        'Employees can only create availability for themselves',
      );
    }

    const subShift = await this.prisma.subShift.findUnique({
      where: { id: createAvailabilityDto.subShiftId },
    });
    if (!subShift) {
      throw new NotFoundException('Sub shift not found');
    }
    this.validateCustomWindow(
      createAvailabilityDto.startTime,
      createAvailabilityDto.endTime,
      subShift.startTime,
      subShift.endTime,
    );

    try {
      const availability = await this.prisma.availability.create({
        data: {
          employeeId: createAvailabilityDto.employeeId,
          subShiftId: createAvailabilityDto.subShiftId,
          startTime: createAvailabilityDto.startTime
            ? new Date(createAvailabilityDto.startTime)
            : undefined,
          endTime: createAvailabilityDto.endTime
            ? new Date(createAvailabilityDto.endTime)
            : undefined,
          status: createAvailabilityDto.status ?? AvailabilityStatus.REGISTERED,
          note: createAvailabilityDto.note,
          createdBy: currentUserId,
          updatedBy: currentUserId,
        },
        include: availabilityWithEmployeeInclude,
      });

      await this.auditLogsService.record({
        actorId: currentUserId,
        action: 'create',
        subject: SUBJECT,
        entityId: availability.id,
        after: availability,
      });

      return AvailabilityMapper.toDto(this.present(availability, ability));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          throw new BadRequestException(
            'Availability for this sub shift already exists',
          );
        }
        if (error.code === 'P2003') {
          throw new BadRequestException('Employee not found');
        }
      }
      throw error;
    }
  }

  async findAll(
    from: Date,
    to: Date,
    ability: AppAbility,
    branchId?: number,
    subShiftId?: number,
  ): Promise<AvailabilityResponseDto[]> {
    const availabilities = await this.prisma.availability.findMany({
      where: {
        subShift: {
          startTime: {
            gte: from,
          },
          endTime: {
            lte: to,
          },
          ...(branchId ? { masterShift: { branchId } } : {}),
        },
        ...(subShiftId ? { subShiftId } : {}),
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: availabilityWithEmployeeInclude,
      orderBy: {
        subShift: { startTime: 'asc' },
      },
    });

    return AvailabilityMapper.toDtos(
      availabilities.map((row) => this.present(row, ability)),
    );
  }

  async findOne(
    id: number,
    ability: AppAbility,
  ): Promise<AvailabilityResponseDto> {
    const availability = await this.prisma.availability.findFirst({
      where: {
        id,
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: availabilityWithEmployeeInclude,
    });

    if (!availability) {
      throw new NotFoundException('Availability not found');
    }

    return AvailabilityMapper.toDto(this.present(availability, ability));
  }

  async update(
    id: number,
    updateAvailabilityDto: UpdateAvailabilityDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<AvailabilityResponseDto> {
    const availability = await this.prisma.availability.findUnique({
      where: { id },
    });

    if (!availability) {
      throw new NotFoundException('Availability not found');
    }

    const employee = await this.getCurrentUserEmployee(currentUserId);

    if (availability.employeeId !== employee.id) {
      throw new ForbiddenException(
        'Employees can only create availability for themselves',
      );
    }

    try {
      const subShift = await this.prisma.subShift.findUnique({
        where: { id: availability.subShiftId },
      });
      if (!subShift) throw new NotFoundException('Sub shift not found');
      this.validateCustomWindow(
        updateAvailabilityDto.startTime,
        updateAvailabilityDto.endTime,
        subShift.startTime,
        subShift.endTime,
      );

      const updatedAvailability = await this.prisma.availability.update({
        where: { id },
        data: {
          ...updateAvailabilityDto,
          startTime: updateAvailabilityDto.startTime
            ? new Date(updateAvailabilityDto.startTime)
            : undefined,
          endTime: updateAvailabilityDto.endTime
            ? new Date(updateAvailabilityDto.endTime)
            : undefined,
          updatedBy: currentUserId,
        },
        include: availabilityWithEmployeeInclude,
      });

      await this.auditLogsService.record({
        actorId: currentUserId,
        action: 'update',
        subject: SUBJECT,
        entityId: id,
        before: availability,
        after: updatedAvailability,
      });

      return AvailabilityMapper.toDto(
        this.present(updatedAvailability, ability),
      );
    } catch (error: any) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          throw new BadRequestException(
            'Availability for this time slot already exists',
          );
        }
        if (error.code === 'P2003') {
          throw new BadRequestException('Employee not found');
        }
      }
      throw error;
    }
  }

  async remove(
    id: number,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<{ message: string }> {
    const availability = await this.prisma.availability.findUnique({
      where: { id },
    });

    if (!availability) {
      throw new NotFoundException('Availability not found');
    }

    if (!ability.can('delete', subject(SUBJECT, availability))) {
      throw new NotFoundException('Availability not found');
    }

    await this.prisma.availability.delete({
      where: { id },
    });

    await this.auditLogsService.record({
      actorId: currentUserId,
      action: 'delete',
      subject: SUBJECT,
      entityId: id,
      before: availability,
    });

    return { message: 'Availability deleted successfully' };
  }

  /**
   * Hide a draft assignment behind its availability: `ASSIGNED` is shown as
   * `REGISTERED` when the caller may not read the assignment it led to (an
   * Employee before the day is published). Decided by the same CASL rule
   * that hides the assignment itself, so the two never disagree. Response
   * only — the stored status is unchanged.
   */
  private present(
    row: AvailabilityWithEmployee,
    ability: AppAbility,
  ): AvailabilityWithEmployee {
    if (row.status !== AvailabilityStatus.ASSIGNED) return row;
    const canSeeAssignment = ability.can(
      'read',
      subject('assignments', {
        employeeId: row.employeeId,
        subShift: {
          masterShift: {
            branchId: row.subShift.masterShift.branchId,
            publishedAt: row.subShift.masterShift.publishedAt,
          },
        },
      }),
    );
    return canSeeAssignment
      ? row
      : { ...row, status: AvailabilityStatus.REGISTERED };
  }

  private validateCustomWindow(
    startTime: string | undefined,
    endTime: string | undefined,
    subShiftStart: Date,
    subShiftEnd: Date,
  ) {
    if (!startTime && !endTime) return;
    if (!startTime || !endTime) {
      throw new BadRequestException(
        'Both startTime and endTime are required when customizing availability time',
      );
    }

    const start = new Date(startTime);
    const end = new Date(endTime);
    if (start >= end) {
      throw new BadRequestException('Start time must be before end time');
    }
    if (start < subShiftStart || end > subShiftEnd) {
      throw new BadRequestException(
        'Availability time must stay within the sub shift window',
      );
    }
  }
}
