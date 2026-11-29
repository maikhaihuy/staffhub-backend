import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermissions } from '@common/decorators/permissions.decorator';
import { AuthenticatedUser } from '@modules/auth/decorators/authenticated-user.decorator';
import { AuthenticatedUserDto } from '@modules/auth/dto/authenticated-user.dto';
import { CaslAbility } from '@modules/auth/decorators/casl-ability.decorator';
import type { AppAbility } from '@modules/casl/casl-ability.factory';
import { CreateMasterShiftDto } from './dto/create-master-shift.dto';
import { UpdateMasterShiftDto } from './dto/update-master-shift.dto';
import { SetClosedDto } from '@common/dto/set-closed.dto';
import { MasterShiftResponseDto } from './dto/master-shift-response.dto';
import { MasterShiftsService } from './master-shift.service';

@ApiTags('master-shifts')
@ApiBearerAuth()
@Controller('master-shifts')
export class MasterShiftsController {
  constructor(private readonly service: MasterShiftsService) {}

  @RequirePermissions({ action: 'create', subject: 'master-shifts' })
  @Post()
  create(
    @Body() dto: CreateMasterShiftDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.create(dto, user.userId, ability);
  }

  @RequirePermissions({ action: 'generate', subject: 'master-shifts' })
  @Post('generate')
  @ApiOperation({
    summary: 'Generate master shift, sub shifts, and tasks from a template',
  })
  generate(
    @Body('masterShiftTemplateId', ParseIntPipe) masterShiftTemplateId: number,
    @Body('workDate') workDate: string,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.generateFromTemplate(
      masterShiftTemplateId,
      workDate,
      user.userId,
      ability,
    );
  }

  @RequirePermissions({ action: 'read', subject: 'master-shifts' })
  @Get()
  findAll(
    @CaslAbility() ability: AppAbility,
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.findAll(
      ability,
      branchId ? Number(branchId) : undefined,
      from,
      to,
    );
  }

  @RequirePermissions({ action: 'read', subject: 'master-shifts' })
  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.findOne(id, ability);
  }

  @RequirePermissions({ action: 'update', subject: 'master-shifts' })
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMasterShiftDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.update(id, dto, user.userId, ability);
  }

  @RequirePermissions({ action: 'update', subject: 'master-shifts' })
  @Patch(':id/closed')
  @ApiOperation({
    summary: 'Close (Đóng cửa) or reopen a whole day',
    description:
      '409 while any khung of the day still has assignments; reopening always succeeds.',
  })
  @ApiOkResponse({ type: MasterShiftResponseDto })
  setClosed(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetClosedDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.setClosed(id, dto.isClosed, user.userId, ability);
  }

  @RequirePermissions({ action: 'delete', subject: 'master-shifts' })
  @Delete(':id')
  remove(
    @Param('id', ParseIntPipe) id: number,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.remove(id, ability);
  }
}
