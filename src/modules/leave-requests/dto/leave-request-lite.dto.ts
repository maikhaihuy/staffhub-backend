import { ApiProperty } from '@nestjs/swagger';
import { LeaveStatus } from '@prisma/client';

export class LeaveRequestLiteDto {
  @ApiProperty({ description: 'Leave request ID', example: 1 })
  id: number;

  @ApiProperty({ description: 'Assignment ID', example: 1 })
  assignmentId: number;

  @ApiProperty({ description: 'Absence employee ID', example: 1 })
  absenceEmployeeId: number;

  @ApiProperty({
    description: 'Replacement employee ID (null until an approver names one)',
    type: Number,
    nullable: true,
    example: 2,
  })
  replacementEmployeeId: number | null;

  @ApiProperty({
    description: 'Leave request status',
    enum: LeaveStatus,
    example: LeaveStatus.PENDING,
  })
  status: LeaveStatus;

  @ApiProperty({ description: 'Created at timestamp' })
  createdAt: Date;
}
