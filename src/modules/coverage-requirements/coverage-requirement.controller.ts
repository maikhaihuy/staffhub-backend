import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermissions } from '@common/decorators/permissions.decorator';
import { AuthenticatedUser } from '@modules/auth/decorators/authenticated-user.decorator';
import { AuthenticatedUserDto } from '@modules/auth/dto/authenticated-user.dto';
import { CaslAbility } from '@modules/auth/decorators/casl-ability.decorator';
import type { AppAbility } from '@modules/casl/casl-ability.factory';
import { CoverageRequirementsService } from './coverage-requirement.service';
import { CreateCoverageRequirementDto } from './dto/create-coverage-requirement.dto';
import { UpdateCoverageRequirementDto } from './dto/update-coverage-requirement.dto';
import { CoverageRequirementResponseDto } from './dto/coverage-requirement-response.dto';

@ApiTags('coverage-requirements')
@Controller('coverage-requirements')
export class CoverageRequirementsController {
  constructor(private readonly service: CoverageRequirementsService) {}

  @RequirePermissions({ action: 'create', subject: 'coverage-requirements' })
  @Post()
  @ApiOperation({
    summary:
      'Create a coverage requirement (minimum concurrent headcount for a time window)',
  })
  @ApiResponse({ status: 201, type: CoverageRequirementResponseDto })
  @ApiResponse({ status: 403, description: 'Branch not managed by caller' })
  @ApiResponse({ status: 404, description: 'Branch not found' })
  @ApiBody({ type: CreateCoverageRequirementDto })
  async create(
    @Body() dto: CreateCoverageRequirementDto,
    @CaslAbility() ability: AppAbility,
    @AuthenticatedUser() user: AuthenticatedUserDto,
  ): Promise<CoverageRequirementResponseDto> {
    return this.service.create(dto, ability, user.userId);
  }

  @RequirePermissions({ action: 'read', subject: 'coverage-requirements' })
  @Get()
  @ApiOperation({ summary: 'List coverage requirements' })
  @ApiQuery({ name: 'branchId', required: false, type: Number })
  @ApiResponse({ status: 200, type: [CoverageRequirementResponseDto] })
  async findAll(
    @CaslAbility() ability: AppAbility,
    @Query('branchId', new ParseIntPipe({ optional: true })) branchId?: number,
  ): Promise<CoverageRequirementResponseDto[]> {
    return this.service.findAll(ability, branchId);
  }

  @RequirePermissions({ action: 'read', subject: 'coverage-requirements' })
  @Get(':id')
  @ApiOperation({ summary: 'Get a coverage requirement by ID' })
  @ApiResponse({ status: 200, type: CoverageRequirementResponseDto })
  @ApiResponse({ status: 404, description: 'Not found or out of scope' })
  async findOne(
    @Param('id', ParseIntPipe) id: number,
    @CaslAbility() ability: AppAbility,
  ): Promise<CoverageRequirementResponseDto> {
    return this.service.findOne(id, ability);
  }

  @RequirePermissions({ action: 'update', subject: 'coverage-requirements' })
  @Patch(':id')
  @ApiOperation({ summary: 'Update a coverage requirement' })
  @ApiResponse({ status: 200, type: CoverageRequirementResponseDto })
  @ApiResponse({ status: 404, description: 'Not found or out of scope' })
  @ApiBody({ type: UpdateCoverageRequirementDto })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCoverageRequirementDto,
    @CaslAbility() ability: AppAbility,
    @AuthenticatedUser() user: AuthenticatedUserDto,
  ): Promise<CoverageRequirementResponseDto> {
    return this.service.update(id, dto, ability, user.userId);
  }

  @RequirePermissions({ action: 'delete', subject: 'coverage-requirements' })
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a coverage requirement' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 404, description: 'Not found or out of scope' })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CaslAbility() ability: AppAbility,
  ): Promise<void> {
    await this.service.remove(id, ability);
  }
}
