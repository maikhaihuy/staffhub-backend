import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTimeLogDto } from './dto/create-time-log.dto';
import { UpdateTimeLogDto } from './dto/update-time-log.dto';
import { VerifyTimeLogDto } from './dto/verify-time-log.dto';
import { TimeLogResponseDto } from './dto/time-log-response.dto';
import { TimeLogStatus, Prisma } from '@prisma/client';
import { timeLogInclude } from './time-tracking.types';
import { TimeLogMapper } from './time-tracking.mapper';
import { subject } from '@casl/ability';
import { AppAbility } from '@modules/casl/casl-ability.factory';
import { accessibleWhere } from '@modules/casl/accessible-where';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { assertCanWrite } from '@modules/casl/scoped-write';

const SUBJECT = 'time-logs';
const VERIFY_REQUIRED =
  'Only a verifier of this time log may set its status or multiplier';

/** Assignment with the branch shape used by branch-scoped conditions. */
const assignmentBranchInclude = {
  subShift: { select: { masterShift: { select: { branchId: true } } } },
} as const;

/**
 * The concrete row a `verify` grant is checked against: the time log's own
 * fields plus its assignment's branch (relation shape of the conditions).
 */
function verifyCandidate(
  employeeId: number,
  assignment: {
    id: number;
    employeeId: number;
    subShift: { masterShift: { branchId: number } };
  },
) {
  return {
    employeeId,
    assignmentId: assignment.id,
    assignment: {
      employeeId: assignment.employeeId,
      subShift: {
        masterShift: { branchId: assignment.subShift.masterShift.branchId },
      },
    },
  };
}

@Injectable()
export class TimeTrackingService {
  constructor(
    private prisma: PrismaService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async create(
    createDto: CreateTimeLogDto,
    currentUserId: number,
    ability: AppAbility,
    callerEmployeeId?: number,
  ): Promise<TimeLogResponseDto> {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: createDto.assignmentId },
      include: assignmentBranchInclude,
    });

    if (!assignment) {
      throw new NotFoundException(
        `Assignment with ID ${createDto.assignmentId} not found`,
      );
    }

    // A self-scoped grant's condition can't be enforced via accessibleBy on
    // a create payload, so it's checked directly against the candidate
    // employeeId: if the caller's ability wouldn't let them create a row for
    // that employee, fall back to their own (guaranteed resolvable — the
    // guard already resolved every condition on this caller's abilities).
    // An unscoped grant's `can()` always passes, so a Manager creating on
    // another employee's behalf is unaffected.
    let employeeId = createDto.employeeId;
    if (
      callerEmployeeId !== undefined &&
      !ability.can('create', subject(SUBJECT, { employeeId }))
    ) {
      employeeId = callerEmployeeId;
    }

    // A time log may only record hours on the employee's own assignment.
    if (assignment.employeeId !== employeeId) {
      throw new BadRequestException(
        'Time log employee must match the assignment employee',
      );
    }

    // Payroll pays VERIFIED time logs at their multiplier, so setting either
    // on create is a verification decision (B31) — whichever role granted
    // `create`.
    // Checked against the concrete row, so a conditional (e.g. branch- or
    // self-scoped) `verify` grant only covers the rows it matches.
    const status = createDto.status ?? TimeLogStatus.PENDING;
    if (status !== TimeLogStatus.PENDING || createDto.multiplier !== 1) {
      assertCanWrite(
        ability,
        'verify',
        SUBJECT,
        verifyCandidate(employeeId, assignment),
        VERIFY_REQUIRED,
      );
    }

    // Verify employee exists
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });

    if (!employee) {
      throw new NotFoundException(`Employee with ID ${employeeId} not found`);
    }

    const timeLog = await this.prisma.timeLog.create({
      data: {
        assignmentId: createDto.assignmentId,
        employeeId,
        actualStartTime: createDto.actualStartTime
          ? new Date(createDto.actualStartTime)
          : null,
        actualEndTime: createDto.actualEndTime
          ? new Date(createDto.actualEndTime)
          : null,
        requestStartTime: createDto.requestStartTime
          ? new Date(createDto.requestStartTime)
          : null,
        requestEndTime: createDto.requestEndTime
          ? new Date(createDto.requestEndTime)
          : null,
        overtimeMinutes: createDto.overtimeMinutes,
        multiplier: createDto.multiplier,
        requestDate: createDto.requestDate
          ? new Date(createDto.requestDate)
          : null,
        requestReason: createDto.requestReason,
        status,
        note: createDto.note,
        createdBy: currentUserId,
        updatedBy: currentUserId,
      },
      include: timeLogInclude,
    });

    await this.auditLogsService.record({
      actorId: currentUserId,
      action: 'create',
      subject: SUBJECT,
      entityId: timeLog.id,
      after: timeLog,
    });

    return TimeLogMapper.toDto(timeLog);
  }

  async findAll(ability: AppAbility): Promise<TimeLogResponseDto[]> {
    const timeLogs = await this.prisma.timeLog.findMany({
      where: {
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: timeLogInclude,
    });

    return TimeLogMapper.toDtos(timeLogs);
  }

  async findOne(id: number, ability: AppAbility): Promise<TimeLogResponseDto> {
    const timeLog = await this.prisma.timeLog.findFirst({
      where: {
        id,
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      include: timeLogInclude,
    });

    if (!timeLog) {
      throw new NotFoundException(`Time log with ID ${id} not found`);
    }

    return TimeLogMapper.toDto(timeLog);
  }

  async findByEmployee(
    employeeId: number,
    ability: AppAbility,
  ): Promise<TimeLogResponseDto[]> {
    const timeLogs = await this.prisma.timeLog.findMany({
      where: {
        employeeId,
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: timeLogInclude,
    });

    return TimeLogMapper.toDtos(timeLogs);
  }

  async findByAssignment(
    assignmentId: number,
    ability: AppAbility,
  ): Promise<TimeLogResponseDto[]> {
    const timeLogs = await this.prisma.timeLog.findMany({
      where: {
        assignmentId,
        AND: [accessibleWhere(ability, 'read', SUBJECT)],
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: timeLogInclude,
    });

    return TimeLogMapper.toDtos(timeLogs);
  }

  async update(
    id: number,
    updateDto: UpdateTimeLogDto,
    currentUserId: number,
    ability: AppAbility,
  ): Promise<TimeLogResponseDto> {
    const existingLog = await this.prisma.timeLog.findUnique({
      where: { id },
      include: { assignment: { include: assignmentBranchInclude } },
    });

    if (!existingLog) {
      throw new NotFoundException(`Time log with ID ${id} not found`);
    }

    // Changing status or multiplier is a verification decision whatever
    // grants `update` (B31) — same rule as on create.
    const changesStatus =
      updateDto.status !== undefined && updateDto.status !== existingLog.status;
    const changesMultiplier =
      updateDto.multiplier !== undefined &&
      updateDto.multiplier !== Number(existingLog.multiplier);
    if (changesStatus || changesMultiplier) {
      assertCanWrite(
        ability,
        'verify',
        SUBJECT,
        verifyCandidate(existingLog.employeeId, existingLog.assignment),
        VERIFY_REQUIRED,
      );
    }

    const data: Prisma.TimeLogUpdateInput = {
      ...updateDto,
      updatedBy: currentUserId,
    };

    // Convert date strings to Date objects
    if (updateDto.actualStartTime) {
      data.actualStartTime = new Date(updateDto.actualStartTime);
    }
    if (updateDto.actualEndTime) {
      data.actualEndTime = new Date(updateDto.actualEndTime);
    }
    if (updateDto.requestStartTime) {
      data.requestStartTime = new Date(updateDto.requestStartTime);
    }
    if (updateDto.requestEndTime) {
      data.requestEndTime = new Date(updateDto.requestEndTime);
    }
    if (updateDto.requestDate) {
      data.requestDate = new Date(updateDto.requestDate);
    }

    const timeLog = await this.prisma.timeLog.update({
      where: { id },
      data,
      include: timeLogInclude,
    });

    await this.auditLogsService.record({
      actorId: currentUserId,
      action: 'update',
      subject: SUBJECT,
      entityId: timeLog.id,
      before: existingLog,
      after: timeLog,
    });

    return TimeLogMapper.toDto(timeLog);
  }

  async verify(
    id: number,
    verifyDto: VerifyTimeLogDto,
    verifierId: number,
  ): Promise<TimeLogResponseDto> {
    const existingLog = await this.prisma.timeLog.findUnique({
      where: { id },
    });

    if (!existingLog) {
      throw new NotFoundException(`Time log with ID ${id} not found`);
    }

    if (existingLog.status === TimeLogStatus.VERIFIED) {
      throw new BadRequestException('Time log is already verified');
    }

    const timeLog = await this.prisma.timeLog.update({
      where: { id },
      data: {
        status: verifyDto.status,
        verifiedBy: verifierId,
        verifiedAt: new Date(),
        note: verifyDto.note || existingLog.note,
        updatedBy: verifierId,
      },
      include: timeLogInclude,
    });

    await this.auditLogsService.record({
      actorId: verifierId,
      action: 'verify',
      subject: SUBJECT,
      entityId: timeLog.id,
      before: existingLog,
      after: timeLog,
    });

    return TimeLogMapper.toDto(timeLog);
  }

  async remove(id: number, currentUserId: number): Promise<void> {
    let deleted;
    try {
      deleted = await this.prisma.timeLog.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException(`Time log with ID ${id} not found`);
      }
      throw error;
    }

    await this.auditLogsService.record({
      actorId: currentUserId,
      action: 'delete',
      subject: SUBJECT,
      entityId: id,
      before: deleted,
    });
  }
}
