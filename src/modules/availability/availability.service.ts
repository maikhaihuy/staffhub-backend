import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CreateAvailabilityDto } from './dto/create-availability.dto';
import { UpdateAvailabilityDto } from './dto/update-availability.dto';
import { AvailabilityResponseDto } from './dto/availability-response.dto';
import { AvailabilityStatus, Prisma } from '@prisma/client';
import { AvailabilityMapper } from './availability.mapper';
import { availabilityWithEmployeeInclude } from './availability.types';
import { userWithEmployeeInclude } from '@modules/users/user.types';
import { AppAbility } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { subject } from '@casl/ability';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { AuthenticatedUserDto } from '@modules/auth/dto/authenticated-user.dto';
import {
  ALREADY_ASSIGNED,
  BRANCH_NOT_MEMBER,
  REGISTRATION_CLOSED,
  SHIFT_CLOSED,
  isEffectivelyClosed,
  isRegistrationClosed,
  weekStartOf,
} from '@common/helpers/schedule.helper';

const SUBJECT = 'availability';

/** The khung a registration targets, with what the registration rules need. */
const khungForRulesInclude = {
  masterShift: {
    select: { branchId: true, workDate: true, isClosed: true },
  },
} satisfies Prisma.SubShiftInclude;

type KhungForRules = Prisma.SubShiftGetPayload<{
  include: typeof khungForRulesInclude;
}>;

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
    currentUser: AuthenticatedUserDto,
  ): Promise<AvailabilityResponseDto> {
    const currentUserId = currentUser.userId;
    const employee = await this.getCurrentUserEmployee(currentUserId);

    if (createAvailabilityDto.employeeId !== employee.id) {
      throw new ForbiddenException(
        'Employees can only create availability for themselves',
      );
    }

    const subShift = await this.findKhungForRules(
      createAvailabilityDto.subShiftId,
    );
    if (!currentUser.branches.includes(subShift.masterShift.branchId)) {
      throw new ForbiddenException(BRANCH_NOT_MEMBER);
    }
    this.assertKhungOpen(subShift);
    await this.assertRegistrationOpen(subShift);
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
          status: AvailabilityStatus.REGISTERED,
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

      return AvailabilityMapper.toDto(availability);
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

    return AvailabilityMapper.toDtos(availabilities);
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

    return AvailabilityMapper.toDto(availability);
  }

  async update(
    id: number,
    updateAvailabilityDto: UpdateAvailabilityDto,
    currentUser: AuthenticatedUserDto,
  ): Promise<AvailabilityResponseDto> {
    const currentUserId = currentUser.userId;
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

    await this.assertNotAssigned(availability);
    const subShift = await this.findKhungForRules(availability.subShiftId);
    this.assertKhungOpen(subShift);
    await this.assertRegistrationOpen(subShift);

    const { startTime, endTime, ...rest } = updateAvailabilityDto;
    const window = this.resolveWindowUpdate(
      startTime,
      endTime,
      subShift.startTime,
      subShift.endTime,
    );

    try {
      const updatedAvailability = await this.prisma.availability.update({
        where: { id },
        data: {
          ...rest,
          ...window,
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

      return AvailabilityMapper.toDto(updatedAvailability);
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
    currentUser: AuthenticatedUserDto,
    ability: AppAbility,
  ): Promise<{ message: string }> {
    const currentUserId = currentUser.userId;
    const availability = await this.prisma.availability.findUnique({
      where: { id },
    });

    if (!availability) {
      throw new NotFoundException('Availability not found');
    }

    if (!ability.can('delete', subject(SUBJECT, availability))) {
      throw new NotFoundException('Availability not found');
    }

    // Withdrawing one's own registration is locked once assigned and bound
    // by the deadline; an Admin removing someone else's row is neither. A
    // closed khung doesn't block it.
    if (availability.employeeId === currentUser.employeeId) {
      await this.assertNotAssigned(availability);
      await this.assertRegistrationOpen(
        await this.findKhungForRules(availability.subShiftId),
      );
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
   * Staff can't change or withdraw a registration once they hold an
   * assignment on that khung (linked or not, whatever the stored status), or
   * while an assignment is still linked to it (e.g. moved to another khung).
   */
  private async assertNotAssigned(availability: {
    id: number;
    employeeId: number;
    subShiftId: number;
  }) {
    const assignment = await this.prisma.assignment.findFirst({
      where: {
        OR: [
          {
            employeeId: availability.employeeId,
            subShiftId: availability.subShiftId,
          },
          { availabilityId: availability.id },
        ],
      },
      select: { id: true },
    });
    if (assignment) throw new ConflictException(ALREADY_ASSIGNED);
  }

  private async findKhungForRules(subShiftId: number): Promise<KhungForRules> {
    const subShift = await this.prisma.subShift.findUnique({
      where: { id: subShiftId },
      include: khungForRulesInclude,
    });
    if (!subShift) throw new NotFoundException('Sub shift not found');
    return subShift;
  }

  /** No registration on a Nghỉ khung or an Đóng cửa day. */
  private assertKhungOpen(subShift: KhungForRules) {
    if (isEffectivelyClosed(subShift)) {
      throw new ConflictException(SHIFT_CLOSED);
    }
  }

  /**
   * Staff registration closes at the deadline of the week holding the
   * khung's work date — the same value the week payload reports.
   */
  private async assertRegistrationOpen(subShift: KhungForRules) {
    const { branchId, workDate } = subShift.masterShift;
    const config = await this.prisma.branchScheduleConfig.findUnique({
      where: { branchId },
      select: { availabilityCloseHoursBefore: true },
    });
    if (
      isRegistrationClosed(
        weekStartOf(workDate),
        config?.availabilityCloseHoursBefore,
      )
    ) {
      throw new ConflictException(REGISTRATION_CLOSED);
    }
  }

  /**
   * PATCH window: both omitted → unchanged; both `null` → cleared (whole
   * khung); both set → validated against the khung; any mix → 400.
   */
  private resolveWindowUpdate(
    startTime: string | null | undefined,
    endTime: string | null | undefined,
    subShiftStart: Date,
    subShiftEnd: Date,
  ): { startTime?: Date | null; endTime?: Date | null } {
    if (startTime === undefined && endTime === undefined) return {};
    if (startTime === null && endTime === null) {
      return { startTime: null, endTime: null };
    }
    if (typeof startTime !== 'string' || typeof endTime !== 'string') {
      throw new BadRequestException(
        'Both startTime and endTime are required when customizing availability time',
      );
    }
    this.validateCustomWindow(startTime, endTime, subShiftStart, subShiftEnd);
    return { startTime: new Date(startTime), endTime: new Date(endTime) };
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
