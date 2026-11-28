import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ShiftStatus, SubShiftType } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  Min,
} from 'class-validator';

export class CreateSubShiftDto {
  @ApiProperty()
  @IsInt()
  masterShiftId!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  subShiftTemplateId?: number;

  @ApiProperty()
  @IsString()
  title!: string;

  @ApiProperty({ enum: SubShiftType })
  @IsEnum(SubShiftType)
  type!: SubShiftType;

  @ApiProperty()
  @IsString()
  startTime!: string;

  @ApiProperty()
  @IsString()
  endTime!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @IsPositive()
  maxAssignments?: number;

  @ApiPropertyOptional({
    description:
      'Minimum number of people the khung needs (định mức). Warnings fire below it; maxAssignments is the ceiling.',
    nullable: true,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  requiredHeadcount?: number | null;

  @ApiPropertyOptional({ enum: ShiftStatus, default: ShiftStatus.ACTIVE })
  @IsOptional()
  @IsEnum(ShiftStatus)
  status?: ShiftStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
