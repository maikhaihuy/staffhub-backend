import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WorkSlotStatus } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';

/** Floating wall-clock times carry the shop time in UTC components. */
const FLOATING_TIME = /Z$/;
const FLOATING_TIME_MESSAGE =
  '$property must be an ISO time ending in Z (floating wall-clock)';

export class CreateAssignmentDto {
  @ApiProperty()
  @IsInt()
  employeeId!: number;

  @ApiProperty()
  @IsInt()
  subShiftId!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  availabilityId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  assignedAt?: string;

  @ApiPropertyOptional({
    enum: WorkSlotStatus,
    default: WorkSlotStatus.SCHEDULED,
  })
  @IsOptional()
  @IsEnum(WorkSlotStatus)
  status?: WorkSlotStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-12-07T10:00:00.000Z',
    description:
      'Planned start inside the khung: floating wall-clock time in UTC components, Z suffix required ' +
      '(10:00 shop time = "…T10:00:00.000Z"). Send both planned times or neither; ' +
      'null for both on PATCH = whole khung. Omitted on create from an availability with a ' +
      'custom window → that window is copied. Moving to another khung without planned times clears them.',
  })
  @ValidateIf((_, value) => value !== null)
  @IsOptional()
  @IsDateString()
  @Matches(FLOATING_TIME, { message: FLOATING_TIME_MESSAGE })
  plannedStartTime?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-12-07T12:00:00.000Z',
    description:
      'Planned end inside the khung, Z suffix required; see plannedStartTime.',
  })
  @ValidateIf((_, value) => value !== null)
  @IsOptional()
  @IsDateString()
  @Matches(FLOATING_TIME, { message: FLOATING_TIME_MESSAGE })
  plannedEndTime?: string | null;
}
