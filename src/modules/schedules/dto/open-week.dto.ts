import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString } from 'class-validator';

export class OpenWeekDto {
  @ApiProperty()
  @IsInt()
  branchId!: number;

  @ApiProperty({
    example: '2026-12-07',
    description: 'Monday of the week (YYYY-MM-DD)',
  })
  @IsString()
  weekStart!: string;

  @ApiPropertyOptional({
    description:
      'Required only when the branch has more than one ACTIVE master shift template',
  })
  @IsOptional()
  @IsInt()
  masterShiftTemplateId?: number;
}
