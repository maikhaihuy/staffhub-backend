import {
  IsString,
  IsOptional,
  IsEmail,
  IsInt,
  ArrayNotEmpty,
  Matches,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UpdateEmployeeDto {
  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  fullName?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  phoneNumber?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  avatar?: string;

  @ApiProperty({ required: false })
  @IsEmail()
  @IsOptional()
  email?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  address?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  dateOfBirth?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  probationStartDate?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  officialStartDate?: string;

  @ApiProperty({
    example: '2026-12-15',
    required: false,
    nullable: true,
    description:
      'First day the employee no longer works (YYYY-MM-DD). null clears it on update.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'terminationDate must be a date in YYYY-MM-DD format',
  })
  terminationDate?: string | null;

  @ApiProperty({ type: [Number], required: false })
  @IsInt({ each: true })
  @IsOptional()
  @ArrayNotEmpty()
  branchIds?: number[];
}
