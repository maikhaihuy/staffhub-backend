import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';

// branchId is the 1:1 key and is not updatable here.
export class UpdateBranchScheduleConfigDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  allowCustomAvailabilityTime?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  availabilityOpenDaysBefore?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  availabilityCloseHoursBefore?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  scheduleGenerationDay?: number;

  @ApiProperty({
    required: false,
    nullable: true,
    description:
      'Most sub shifts (khung) one employee may be assigned per work date; null = no limit',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxKhungPerDay?: number | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  note?: string;
}
