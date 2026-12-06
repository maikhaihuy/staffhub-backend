import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsString,
  IsOptional,
  IsEnum,
  ValidateIf,
} from 'class-validator';
import { LeaveStatus } from '@prisma/client';

export class UpdateLeaveRequestDto {
  @ApiProperty({
    description:
      'Replacement employee ID; null clears it, omitted leaves it unchanged. Requires approve:leave-requests',
    required: false,
    nullable: true,
    type: Number,
    example: 2,
  })
  @ValidateIf((_, value) => value !== null)
  @IsOptional()
  @IsInt()
  replacementEmployeeId?: number | null;

  @ApiProperty({
    description: 'Reason for leave',
    required: false,
    example: 'Family emergency',
  })
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiProperty({
    description: 'Additional notes',
    required: false,
    example: 'Will return next week',
  })
  @IsOptional()
  @IsString()
  note?: string;

  @ApiProperty({
    description: 'Leave request status',
    enum: LeaveStatus,
    required: false,
  })
  @IsOptional()
  @IsEnum(LeaveStatus)
  status?: LeaveStatus;
}
