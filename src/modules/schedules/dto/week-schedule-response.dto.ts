import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AvailabilityStatus,
  SubShiftType,
  WorkSlotStatus,
} from '@prisma/client';

export class WeekAssignmentDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  employeeId!: number;

  @ApiProperty()
  employeeName!: string;

  @ApiPropertyOptional({ nullable: true })
  availabilityId!: number | null;

  @ApiProperty({ enum: WorkSlotStatus })
  status!: WorkSlotStatus;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Planned start inside the khung; null = whole khung',
  })
  plannedStartTime!: Date | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Planned end inside the khung; null = whole khung',
  })
  plannedEndTime!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;
}

export class WeekAvailabilityDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  employeeId!: number;

  @ApiProperty()
  employeeName!: string;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Custom window start (floating wall-clock); null = whole khung',
  })
  startTime!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  endTime!: Date | null;

  @ApiProperty({ enum: AvailabilityStatus })
  status!: AvailabilityStatus;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;
}

export class WeekKhungDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: SubShiftType })
  type!: SubShiftType;

  @ApiProperty()
  startTime!: Date;

  @ApiProperty()
  endTime!: Date;

  @ApiPropertyOptional({ nullable: true })
  requiredHeadcount!: number | null;

  @ApiPropertyOptional({ nullable: true })
  maxAssignments!: number | null;

  @ApiProperty({ description: 'Khung closed (Nghỉ)' })
  isClosed!: boolean;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiProperty({ type: [WeekAssignmentDto] })
  assignments!: WeekAssignmentDto[];

  @ApiProperty({ type: [WeekAvailabilityDto] })
  availabilities!: WeekAvailabilityDto[];
}

export class WeekDayDto {
  @ApiProperty({ description: 'Master shift id' })
  id!: number;

  @ApiProperty()
  workDate!: Date;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  startTime!: Date;

  @ApiProperty()
  endTime!: Date;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Null = Nháp; set when the week is published (Đã chốt)',
  })
  publishedAt!: Date | null;

  @ApiProperty({ description: 'Whole day closed (Đóng cửa)' })
  isClosed!: boolean;

  @ApiProperty({ type: [WeekKhungDto] })
  subShifts!: WeekKhungDto[];
}

export class WeekScheduleResponseDto {
  @ApiProperty()
  branchId!: number;

  @ApiProperty({ description: 'Monday (work date)' })
  weekStart!: Date;

  @ApiProperty({ description: 'Sunday (work date)' })
  weekEnd!: Date;

  @ApiProperty({
    description:
      'Staff registration closes at this shop wall-clock time (floating convention)',
  })
  registrationDeadline!: Date;

  @ApiProperty()
  registrationClosed!: boolean;

  @ApiProperty({
    type: [WeekDayDto],
    description: 'Master shifts dated in the week; dates not opened are absent',
  })
  days!: WeekDayDto[];
}
