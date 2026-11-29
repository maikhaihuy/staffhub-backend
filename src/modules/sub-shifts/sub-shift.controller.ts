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
import { CreateSubShiftDto } from './dto/create-sub-shift.dto';
import { UpdateSubShiftDto } from './dto/update-sub-shift.dto';
import { SetClosedDto } from '@common/dto/set-closed.dto';
import { SubShiftResponseDto } from './dto/sub-shift-response.dto';
import { SubShiftsService } from './sub-shift.service';

@ApiTags('sub-shifts')
@ApiBearerAuth()
@Controller('sub-shifts')
export class SubShiftsController {
  constructor(private readonly service: SubShiftsService) {}

  @RequirePermissions({ action: 'create', subject: 'sub-shifts' })
  @Post()
  create(
    @Body() dto: CreateSubShiftDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.create(dto, user.userId, ability);
  }

  @RequirePermissions({ action: 'read', subject: 'sub-shifts' })
  @Get()
  findAll(
    @CaslAbility() ability: AppAbility,
    @Query('masterShiftId') masterShiftId?: string,
  ) {
    return this.service.findAll(
      ability,
      masterShiftId ? Number(masterShiftId) : undefined,
    );
  }

  @RequirePermissions({ action: 'read', subject: 'sub-shifts' })
  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.findOne(id, ability);
  }

  @RequirePermissions({ action: 'update', subject: 'sub-shifts' })
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateSubShiftDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.update(id, dto, user.userId, ability);
  }

  @RequirePermissions({ action: 'update', subject: 'sub-shifts' })
  @Patch(':id/closed')
  @ApiOperation({
    summary: 'Close (Nghỉ) or reopen one khung',
    description:
      '409 while the khung still has assignments; reopening always succeeds.',
  })
  @ApiOkResponse({ type: SubShiftResponseDto })
  setClosed(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetClosedDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.setClosed(id, dto.isClosed, user.userId, ability);
  }

  @RequirePermissions({ action: 'delete', subject: 'sub-shifts' })
  @Delete(':id')
  remove(
    @Param('id', ParseIntPipe) id: number,
    @CaslAbility() ability: AppAbility,
  ) {
    return this.service.remove(id, ability);
  }
}
