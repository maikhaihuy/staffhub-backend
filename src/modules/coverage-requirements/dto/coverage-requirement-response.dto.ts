import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CoverageRequirementResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  branchId!: number;

  @ApiProperty({
    description: '0 = Sunday … 6 = Saturday, ascending',
    type: [Number],
  })
  daysOfWeek!: number[];

  @ApiProperty({ description: 'Floating wall-clock time (UTC components)' })
  startTime!: Date;

  @ApiProperty({ description: 'Floating wall-clock time (UTC components)' })
  endTime!: Date;

  @ApiProperty({ description: 'Minimum concurrent headcount' })
  minHeadcount!: number;

  @ApiPropertyOptional({ nullable: true })
  note?: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  createdBy!: number;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty()
  updatedBy!: number;
}
