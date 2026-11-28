import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateCoverageRequirementDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @IsPositive()
  branchId!: number;

  @ApiProperty({
    description:
      'Weekdays the requirement applies to: 0 = Sunday … 6 = Saturday',
    example: [0],
    type: [Number],
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek!: number[];

  @ApiProperty({
    description:
      'Window start, shop-local wall-clock time in UTC components (floating convention)',
    example: '1970-01-01T10:00:00.000Z',
  })
  @IsString()
  startTime!: string;

  @ApiProperty({
    description: 'Window end (same convention, same day, after startTime)',
    example: '1970-01-01T16:00:00.000Z',
  })
  @IsString()
  endTime!: string;

  @ApiProperty({
    description:
      'Minimum number of people present at the same time during the window',
    example: 3,
  })
  @IsInt()
  @Min(1)
  minHeadcount!: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  note?: string | null;
}
