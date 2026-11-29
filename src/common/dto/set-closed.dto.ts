import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/** Body of `PATCH /master-shifts/:id/closed` and `PATCH /sub-shifts/:id/closed`. */
export class SetClosedDto {
  @ApiProperty({
    description:
      'true = close (day: Đóng cửa, khung: Nghỉ); false = reopen. Closing is rejected with 409 while there are assignments.',
  })
  @IsBoolean()
  isClosed!: boolean;
}
