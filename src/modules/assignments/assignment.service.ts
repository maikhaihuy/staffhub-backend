import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AttendanceAction,
  AvailabilityStatus,
  Prisma,
  TaskStatus,
  TaskType,
  WorkSlotStatus,
} from '@prisma/client';
import { PrismaService } from '@modules/prisma/prisma.service';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { AssignmentCheckInDto } from './dto/check-in.dto';
import { AssignmentCheckOutDto } from './dto/check-out.dto';
import { assignmentInclude } from './assignment.types';
import { AssignmentMapper } from './assignment.mapper';
import { subject } from '@casl/ability';
import { AppAbility } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import {
  assertCanWrite,
  foundOr404,
  inScope,
} from '@modules/casl/scoped-write';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import {
  ASSIGN_CLOSED_MESSAGE,
  isEffectivelyClosed,
} from '@common/helpers/schedule.helper';

const SUBJECT = 'assignments';

type PlannedWindow = { start: Date | null; end: Date | null };

const NO_WINDOW: PlannedWindow = { start: null, end: null };

const PLANNED_BOTH_REQUIRED = 'Cần nhập cả giờ bắt đầu và giờ kết thúc dự kiến';

/**
 * The body's planned pair, or undefined when it carries neither key. Both
 * keys must be sent together (values or both null); one alone → 400.
 */
function windowFromBody(dto: {
  plannedStartTime?: string | null;
  plannedEndTime?: string | null;
}): PlannedWindow | undefined {
  const hasStart = dto.plannedStartTime !== undefined;
  const hasEnd = dto.plannedEndTime !== undefined;
  if (!hasStart && !hasEnd) return undefined;
  if (hasStart !== hasEnd) {
    throw new BadRequestException(PLANNED_BOTH_REQUIRED);
  }
  return {
    start: dto.plannedStartTime ? new Date(dto.plannedStartTime) : null,
    end: dto.plannedEndTime ? new Date(dto.plannedEndTime) : null,
  };
}

@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async create(
    dto: CreateAssignmentDto,
    currentUserId: number,
    ability: AppAbility,
  ) {
    const { subShift, availability } = await this.validateCreate(dto);
    // Body pair (validated below) wins; otherwise copy the registered
    // window, falling back to the whole khung if the khung has since been
    // narrowed so the window no longer fits.
    const bodyWindow = windowFromBody(dto);
    const registered: PlannedWindow =
      availability?.startTime && availability.endTime
        ? { start: availability.startTime, end: availability.endTime }
        : NO_WINDOW;
    const planned =
      bodyWindow ??
      (this.fitsKhung(registered, subShift) ? registered : NO_WINDOW);
    assertCanWrite(ability, 'create', SUBJECT, {
      subShift: { masterShift: { branchId: subShift.masterShift.branchId } },
    });
    if (isEffectivelyClosed(subShift)) {
      throw new ConflictException(ASSIGN_CLOSED_MESSAGE);
    }
    if (bodyWindow) this.validatePlannedWindow(bodyWindow, subShift);

    try {
      const assignment = await this.prisma.$transaction(async (tx) => {
        const created = await tx.assignment.create({
          data: {
            employeeId: dto.employeeId,
            subShiftId: dto.subShiftId,
            availabilityId: dto.availabilityId,
            assignedAt: dto.assignedAt ? new Date(dto.assignedAt) : new Date(),
            status: dto.status ?? WorkSlotStatus.SCHEDULED,
            note: dto.note,
            plannedStartTime: planned.start,
            plannedEndTime: planned.end,
            createdBy: currentUserId,
            updatedBy: currentUserId,
          },
          include: assignmentInclude,
        });

        if (dto.availabilityId) {
          await this.setRegistrationStatus(
            tx,
            dto.availabilityId,
            AvailabilityStatus.ASSIGNED,
            currentUserId,
          );
        }

        await this.auditLogsService.record(
          {
            actorId: currentUserId,
            action: 'create',
            subject: SUBJECT,
            entityId: created.id,
            after: created,
          },
          tx,
        );

        return created;
      });

      return AssignmentMapper.toDto(assignment);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Employee is already assigned to this sub shift',
        );
      }
      throw error;
    }
  }

  async findAll(
    employeeId?: number,
    subShiftId?: number,
    ability?: AppAbility,
  ) {
    const assignments = await this.prisma.assignment.findMany({
      where: {
        ...(employeeId ? { employeeId } : {}),
        ...(subShiftId ? { subShiftId } : {}),
        ...(ability
          ? { AND: [accessibleWhere(ability, 'read', SUBJECT)] }
          : {}),
      },
      include: assignmentInclude,
      orderBy: [{ assignedAt: 'desc' }],
    });
    return AssignmentMapper.toDtos(assignments);
  }

  async findOne(id: number, ability?: AppAbility) {
    const assignment = await this.prisma.assignment.findFirst({
      where: {
        id,
        ...(ability
          ? { AND: [accessibleWhere(ability, 'read', SUBJECT)] }
          : {}),
      },
      include: assignmentInclude,
    });
    if (!assignment) throw new NotFoundException('Assignment not found');
    return AssignmentMapper.toDto(assignment);
  }

  async update(
    id: number,
    dto: UpdateAssignmentDto,
    currentUserId: number,
    ability: AppAbility,
  ) {
    const existing = await this.findInScope(id, ability, 'update');
    const { subShift } = await this.validateCreate({
      employeeId: dto.employeeId ?? existing.employeeId,
      subShiftId: dto.subShiftId ?? existing.subShiftId,
      availabilityId:
        dto.availabilityId ?? existing.availabilityId ?? undefined,
    });
    const movesKhung =
      dto.subShiftId !== undefined && dto.subShiftId !== existing.subShiftId;
    if (movesKhung) {
      assertCanWrite(ability, 'update', SUBJECT, {
        subShift: { masterShift: { branchId: subShift.masterShift.branchId } },
      });
      if (isEffectivelyClosed(subShift)) {
        throw new ConflictException(ASSIGN_CLOSED_MESSAGE);
      }
    }

    // Body pair wins (null/null clears) and is validated against the final
    // khung; a khung move without one clears the window, which belonged to
    // the old khung; otherwise the stored pair is kept untouched (not
    // re-validated: a khung narrowed later must not block unrelated edits).
    const { plannedStartTime, plannedEndTime, ...rest } = dto;
    const bodyWindow = windowFromBody({ plannedStartTime, plannedEndTime });
    if (bodyWindow) this.validatePlannedWindow(bodyWindow, subShift);
    const planned =
      bodyWindow ??
      (movesKhung
        ? NO_WINDOW
        : { start: existing.plannedStartTime, end: existing.plannedEndTime });

    const updated = await this.prisma.assignment.update({
      where: { id },
      data: {
        ...rest,
        assignedAt: dto.assignedAt ? new Date(dto.assignedAt) : undefined,
        plannedStartTime: planned.start,
        plannedEndTime: planned.end,
        updatedBy: currentUserId,
      },
      include: assignmentInclude,
    });

    await this.auditLogsService.record({
      actorId: currentUserId,
      action: 'update',
      subject: SUBJECT,
      entityId: id,
      before: existing as unknown as Record<string, unknown>,
      after: updated,
    });

    return AssignmentMapper.toDto(updated);
  }

  async remove(id: number, currentUserId: number, ability: AppAbility) {
    const existing = await this.findInScope(id, ability, 'delete');
    // Mirror of create: the registration it came from is open again, so the
    // employee can change or withdraw it (staff-draft-visibility D4).
    await this.prisma.$transaction(async (tx) => {
      await tx.assignment.delete({ where: { id } });
      if (existing.availabilityId) {
        await this.setRegistrationStatus(
          tx,
          existing.availabilityId,
          AvailabilityStatus.REGISTERED,
          currentUserId,
        );
      }
      await this.auditLogsService.record(
        {
          actorId: currentUserId,
          action: 'delete',
          subject: SUBJECT,
          entityId: id,
          before: existing as unknown as Record<string, unknown>,
        },
        tx,
      );
    });

    return { message: 'Assignment deleted successfully' };
  }

  /**
   * Flip the registration an assignment came from (ASSIGNED on create,
   * REGISTERED on remove) and audit it on the `availability` subject, inside
   * the caller's transaction.
   */
  private async setRegistrationStatus(
    tx: Prisma.TransactionClient,
    availabilityId: number,
    status: AvailabilityStatus,
    actorId: number,
  ) {
    const before = await tx.availability.findUnique({
      where: { id: availabilityId },
    });
    const after = await tx.availability.update({
      where: { id: availabilityId },
      data: { status, updatedBy: actorId },
    });
    await this.auditLogsService.record(
      {
        actorId,
        action: 'update',
        subject: 'availability',
        entityId: availabilityId,
        before,
        after,
      },
      tx,
    );
  }

  async checkIn(
    id: number,
    dto: AssignmentCheckInDto,
    currentUserId: number,
    ability: AppAbility,
  ) {
    const assignment = await this.findAssignmentOrThrow(
      id,
      'check-in',
      ability,
    );
    if (assignment.status !== WorkSlotStatus.SCHEDULED) {
      throw new BadRequestException(
        'Only scheduled assignments can be checked in',
      );
    }
    const actualStartTime = dto.actualStartTime
      ? new Date(dto.actualStartTime)
      : new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.assignment.update({
        where: { id },
        data: {
          actualStartTime,
          status: WorkSlotStatus.IN_PROGRESS,
          note: dto.note ?? assignment.note,
          updatedBy: currentUserId,
        },
        include: assignmentInclude,
      });
      await tx.attendanceHistory.create({
        data: {
          assignmentId: id,
          action: AttendanceAction.CHECK_IN,
          detail: {
            actualStartTime: actualStartTime.toISOString(),
            note: dto.note,
          },
          createdBy: currentUserId,
        },
      });
      return result;
    });

    await this.auditLogsService.record({
      actorId: currentUserId,
      action: 'check-in',
      subject: SUBJECT,
      entityId: id,
      before: assignment,
      after: updated,
    });

    return AssignmentMapper.toDto(updated);
  }

  async checkOut(
    id: number,
    dto: AssignmentCheckOutDto,
    currentUserId: number,
    ability: AppAbility,
  ) {
    const assignment = await this.findAssignmentOrThrow(
      id,
      'check-out',
      ability,
    );
    if (
      assignment.status !== WorkSlotStatus.IN_PROGRESS &&
      assignment.status !== WorkSlotStatus.COMPLETED
    ) {
      throw new BadRequestException(
        'Only checked-in assignments can be checked out',
      );
    }
    if (!assignment.actualStartTime) {
      throw new BadRequestException('Cannot check out before checking in');
    }

    const taskGate = await this.getCheckoutTaskGate(assignment.subShiftId);
    if (taskGate.blockingTasks.length > 0) {
      throw new BadRequestException({
        message: 'Mandatory tasks must be completed before checkout',
        blockingTasks: taskGate.blockingTasks,
      });
    }

    const actualEndTime = dto.actualEndTime
      ? new Date(dto.actualEndTime)
      : new Date();
    if (actualEndTime <= assignment.actualStartTime) {
      throw new BadRequestException(
        'Checkout time must be after check-in time',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.assignment.update({
        where: { id },
        data: {
          actualEndTime,
          status: WorkSlotStatus.COMPLETED,
          note: dto.note ?? assignment.note,
          updatedBy: currentUserId,
        },
        include: assignmentInclude,
      });
      await tx.attendanceHistory.create({
        data: {
          assignmentId: id,
          action: AttendanceAction.CHECK_OUT,
          detail: {
            actualEndTime: actualEndTime.toISOString(),
            note: dto.note,
            warnings: taskGate.warnings,
          },
          createdBy: currentUserId,
        },
      });
      return result;
    });

    await this.auditLogsService.record({
      actorId: currentUserId,
      action: 'check-out',
      subject: SUBJECT,
      entityId: id,
      before: assignment,
      after: updated,
    });

    return {
      assignment: AssignmentMapper.toDto(updated),
      warnings: taskGate.warnings,
    };
  }

  private async validateCreate(dto: {
    employeeId: number;
    subShiftId: number;
    availabilityId?: number;
  }) {
    const [employee, subShift] = await Promise.all([
      this.prisma.employee.findUnique({ where: { id: dto.employeeId } }),
      this.prisma.subShift.findUnique({
        where: { id: dto.subShiftId },
        include: {
          masterShift: { select: { branchId: true, isClosed: true } },
        },
      }),
    ]);
    if (!employee) throw new NotFoundException('Employee not found');
    if (!subShift) throw new NotFoundException('Sub shift not found');
    if (!dto.availabilityId) return { subShift, availability: null };

    const availability = await this.prisma.availability.findUnique({
      where: { id: dto.availabilityId },
    });
    if (!availability) throw new NotFoundException('Availability not found');
    if (
      availability.employeeId !== dto.employeeId ||
      availability.subShiftId !== dto.subShiftId
    ) {
      throw new BadRequestException(
        'Availability must belong to the same employee and sub shift',
      );
    }
    return { subShift, availability };
  }

  private fitsKhung(
    planned: PlannedWindow,
    khung: { startTime: Date; endTime: Date },
  ): boolean {
    return (
      !planned.start ||
      !planned.end ||
      (planned.start.getTime() >= khung.startTime.getTime() &&
        planned.end.getTime() <= khung.endTime.getTime())
    );
  }

  /** Both or neither, start < end, inside the khung (floating times). */
  private validatePlannedWindow(
    planned: PlannedWindow,
    khung: { startTime: Date; endTime: Date },
  ) {
    const { start, end } = planned;
    if (!start && !end) return;
    if (!start || !end) {
      throw new BadRequestException(PLANNED_BOTH_REQUIRED);
    }
    if (start.getTime() >= end.getTime()) {
      throw new BadRequestException(
        'Giờ bắt đầu dự kiến phải trước giờ kết thúc',
      );
    }
    if (
      start.getTime() < khung.startTime.getTime() ||
      end.getTime() > khung.endTime.getTime()
    ) {
      throw new BadRequestException('Giờ dự kiến phải nằm trong khung');
    }
  }

  /** Existing assignment the caller may `action` on; out of scope → 404. */
  private async findInScope(
    id: number,
    ability: AppAbility,
    action: 'update' | 'delete',
  ) {
    return AssignmentMapper.toDto(
      foundOr404(
        await this.prisma.assignment.findFirst({
          where: inScope(id, ability, action, SUBJECT),
          include: assignmentInclude,
        }),
        'Assignment not found',
      ),
    );
  }

  private async findAssignmentOrThrow(
    id: number,
    action: string,
    ability: AppAbility,
  ) {
    const assignment = await this.prisma.assignment.findFirst({
      where: { id },
      include: { subShift: true },
    });
    if (!assignment) throw new NotFoundException('Assignment not found');
    // check-in/check-out are self-only for every role (D6 in design.md):
    // an instance-level check against the fetched row, not a query filter,
    // since there's no list being built here.
    if (!ability.can(action, subject(SUBJECT, assignment))) {
      throw new NotFoundException('Assignment not found');
    }
    return assignment;
  }

  private async getCheckoutTaskGate(subShiftId: number) {
    const subShift = await this.prisma.subShift.findUnique({
      where: { id: subShiftId },
      select: { masterShiftId: true },
    });
    if (!subShift) throw new NotFoundException('Sub shift not found');

    const tasks = await this.prisma.task.findMany({
      where: {
        OR: [
          {
            masterShiftId: subShift.masterShiftId,
            type: { in: [TaskType.SHARED_MANDATORY, TaskType.SHARED_OPTIONAL] },
          },
          { subShiftId, type: TaskType.DEDICATED },
        ],
      },
      include: { completion: true },
    });

    const pending = tasks.filter(
      (task) => task.status !== TaskStatus.COMPLETED,
    );
    return {
      blockingTasks: pending
        .filter(
          (task) =>
            task.type === TaskType.SHARED_MANDATORY ||
            task.type === TaskType.DEDICATED,
        )
        .map((task) => ({ id: task.id, title: task.title, type: task.type })),
      warnings: pending
        .filter((task) => task.type === TaskType.SHARED_OPTIONAL)
        .map((task) => ({ id: task.id, title: task.title, type: task.type })),
    };
  }
}
