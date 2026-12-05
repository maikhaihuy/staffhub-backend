import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsOptional,
  IsString,
  ValidateIf,
} from 'class-validator';

/**
 * Times: omit both to keep the window, send both to change it, send both
 * `null` to clear it (whole khung). Any other mix → 400.
 */
export class UpdateAvailabilityDto {
  @ApiPropertyOptional({ example: '2023-01-01T08:00:00Z', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsDateString()
  startTime?: string | null;

  @ApiPropertyOptional({ example: '2023-01-01T16:00:00Z', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsDateString()
  endTime?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}
