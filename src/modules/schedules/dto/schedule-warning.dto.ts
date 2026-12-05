import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  SCHEDULE_WARNING_CODES,
  type ScheduleWarningCode,
  type ScheduleWarningLevel,
} from '../schedule-validation.types';

/** One rule warning of a planned week (schedule-rule-validation). */
export class ScheduleWarningDto {
  @ApiProperty({
    enum: ['hard'],
    description: 'Only hard rules exist for now; warnings never block',
  })
  level!: ScheduleWarningLevel;

  @ApiProperty({ enum: SCHEDULE_WARNING_CODES })
  code!: ScheduleWarningCode;

  @ApiProperty({ example: '2026-12-07', description: 'Work date YYYY-MM-DD' })
  date!: string;

  @ApiPropertyOptional({ description: 'Present when about one khung' })
  subShiftId?: number;

  @ApiPropertyOptional({ description: 'Present when about one employee' })
  employeeId?: number;

  @ApiPropertyOptional({
    example: '2026-12-07T08:00:00.000Z',
    description:
      'Start of the time range (floating wall-clock; time-range warnings only)',
  })
  from?: string;

  @ApiPropertyOptional({
    example: '2026-12-07T10:00:00.000Z',
    description: 'End of the time range, exclusive',
  })
  to?: string;

  @ApiProperty({
    example: 'Thiếu người: Sáng T2 07/12 08:00–10:00 có 1/2',
    description: 'Vietnamese message for the manager',
  })
  message!: string;
}
