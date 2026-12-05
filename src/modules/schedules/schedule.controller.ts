import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermissions } from '@common/decorators/permissions.decorator';
import { AuthenticatedUser } from '@modules/auth/decorators/authenticated-user.decorator';
import { AuthenticatedUserDto } from '@modules/auth/dto/authenticated-user.dto';
import { CaslAbility } from '@modules/auth/decorators/casl-ability.decorator';
import type { AppAbility } from '@modules/casl/casl-ability.factory';
import { OpenWeekDto } from './dto/open-week.dto';
import { WeekScheduleResponseDto } from './dto/week-schedule-response.dto';
import { ScheduleWarningDto } from './dto/schedule-warning.dto';
import { SchedulesService } from './schedule.service';

@ApiTags('schedules')
@ApiBearerAuth()
@Controller('schedules/weeks')
export class SchedulesController {
  constructor(private readonly service: SchedulesService) {}

  @RequirePermissions({ action: 'generate', subject: 'master-shifts' })
  @Post()
  @ApiOperation({
    summary: 'Open a week (Nháp) from the branch template',
    description:
      'Creates Monday..Sunday unpublished, skipping dates that already have a master shift. Idempotent.',
  })
  @ApiCreatedResponse({ type: WeekScheduleResponseDto })
  openWeek(
    @Body() dto: OpenWeekDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.openWeek(dto, user.userId, ability);
  }

  @RequirePermissions({ action: 'generate', subject: 'master-shifts' })
  @Get(':weekStart')
  @ApiOperation({
    summary: 'Week planning view: days → khung → assignments + availabilities',
  })
  @ApiQuery({ name: 'branchId', type: Number })
  @ApiOkResponse({ type: WeekScheduleResponseDto })
  getWeek(
    @Param('weekStart') weekStart: string,
    @Query('branchId', ParseIntPipe) branchId: number,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.getWeek(weekStart, branchId, ability);
  }

  @RequirePermissions({ action: 'generate', subject: 'master-shifts' })
  @Get(':weekStart/validation')
  @ApiOperation({
    summary: 'Rule warnings for a planned week',
    description:
      'Hard-rule warnings (registration, termination, khung per day, probation company, headcount, coverage, capacity) for every day of the week, published or not. Never blocks anything. A week that was not opened returns [].',
  })
  @ApiQuery({ name: 'branchId', type: Number })
  @ApiOkResponse({ type: ScheduleWarningDto, isArray: true })
  validateWeek(
    @Param('weekStart') weekStart: string,
    @Query('branchId', ParseIntPipe) branchId: number,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.validateWeek(weekStart, branchId, ability);
  }

  @RequirePermissions({ action: 'publish', subject: 'master-shifts' })
  @Post(':weekStart/publish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Publish a week (Đã chốt)',
    description:
      'Stamps publishedAt on every unpublished day of the week. Staff see assignments only of published days.',
  })
  @ApiQuery({ name: 'branchId', type: Number })
  @ApiOkResponse({ type: WeekScheduleResponseDto })
  publishWeek(
    @Param('weekStart') weekStart: string,
    @Query('branchId', ParseIntPipe) branchId: number,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.publishWeek(weekStart, branchId, user.userId, ability);
  }
}
