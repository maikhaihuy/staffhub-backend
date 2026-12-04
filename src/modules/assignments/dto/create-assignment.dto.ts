import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WorkSlotStatus } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  ValidateIf,
} from 'class-validator';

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
      'Planned start inside the khung (floating wall-clock). Send both planned times or neither; ' +
      'null for both on PATCH = whole khung. Omitted on create from an availability with a ' +
      'custom window → that window is copied. Moving to another khung without planned times clears them.',
  })
  @ValidateIf((_, value) => value !== null)
  @IsOptional()
  @IsDateString()
  plannedStartTime?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-12-07T12:00:00.000Z',
    description: 'Planned end inside the khung; see plannedStartTime.',
  })
  @ValidateIf((_, value) => value !== null)
  @IsOptional()
  @IsDateString()
  plannedEndTime?: string | null;
}
