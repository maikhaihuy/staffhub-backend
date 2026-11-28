import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  ForbiddenException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { EmployeesService } from './employee.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { UpdateMyEmployeeProfileDto } from './dto/update-my-employee-profile.dto';
import {
  EmployeeCreatedResponseDto,
  EmployeeResponseDto,
} from './dto/employee-response.dto';
import { ApiTags, ApiOperation, ApiResponse, ApiBody } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { SkipPermissions } from '@common/decorators/skip-permissions.decorator';
import { EmployeeHourlyRateResponseDto } from '@modules/employee-hourly-rates/dto/employee-hourly-rate-response.dto';
import { UpsertEmployeeHourlyRateDto } from '@modules/employee-hourly-rates/dto/upsert-employee-hourly-rate.dto';
import { AuthenticatedUserDto } from '@modules/auth/dto/authenticated-user.dto';
import { AuthenticatedUser } from '@modules/auth/decorators/authenticated-user.decorator';
import { CaslAbility } from '@modules/auth/decorators/casl-ability.decorator';
import type { AppAbility } from '@modules/casl/casl-ability.factory';

@ApiTags('employees')
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService) {}

  @RequirePermissions({ action: 'create', subject: 'employees' })
  @Post()
  @ApiOperation({
    summary:
      'Create a new employee with hourly rate and branches with hourly rate and branches',
  })
  @ApiResponse({
    status: 201,
    description:
      'The employee has been successfully created. The response includes a one-time temporaryPassword — capture it now, it is never returned again.',
    type: EmployeeCreatedResponseDto,
  })
  @ApiBody({ type: CreateEmployeeDto })
  async create(
    @Body() createEmployeeDto: CreateEmployeeDto,
    @AuthenticatedUser() currentUser: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ): Promise<EmployeeCreatedResponseDto> {
    return await this.employeesService.create(
      createEmployeeDto,
      currentUser.userId,
      ability,
    );
  }

  @RequirePermissions({ action: 'read', subject: 'employees' })
  @Get()
  @ApiOperation({ summary: 'Retrieve a list of all employees' })
  @ApiResponse({
    status: 200,
    description: 'A list of employees.',
    type: [EmployeeResponseDto],
  })
  async findAll(
    @CaslAbility() ability: AppAbility,
  ): Promise<EmployeeResponseDto[]> {
    return await this.employeesService.findAll(ability);
  }

  @RequirePermissions({ action: 'read', subject: 'employees' })
  @Get(':id')
  @ApiOperation({ summary: 'Retrieve an employee by ID' })
  @ApiResponse({
    status: 200,
    description: 'The employee found by ID.',
    type: EmployeeResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Employee not found.' })
  async findOne(
    @Param('id') id: string,
    @CaslAbility() ability: AppAbility,
  ): Promise<EmployeeResponseDto> {
    return await this.employeesService.findOne(+id, ability);
  }

  @SkipPermissions()
  @Patch('me')
  @ApiOperation({
    summary:
      "Update the caller's own Employee record (phoneNumber/email/address only)",
  })
  @ApiResponse({
    status: 200,
    description: "The caller's own employee record has been updated.",
    type: EmployeeResponseDto,
  })
  @ApiResponse({
    status: 403,
    description: 'The caller has no linked Employee record.',
  })
  @ApiBody({ type: UpdateMyEmployeeProfileDto })
  async updateMe(
    @Body() dto: UpdateMyEmployeeProfileDto,
    @AuthenticatedUser() currentUser: AuthenticatedUserDto,
  ): Promise<EmployeeResponseDto> {
    if (!currentUser.employeeId) {
      throw new ForbiddenException('User must be associated with an employee');
    }
    // Self-service: the route itself scopes the write to the caller's own
    // employee and a 3-field DTO, so no managed-branch check applies (null).
    return await this.employeesService.update(
      currentUser.employeeId,
      dto,
      currentUser.userId,
      null,
    );
  }

  @RequirePermissions({ action: 'update', subject: 'employees' })
  @Patch(':id')
  @ApiOperation({ summary: 'Update an employee by ID' })
  @ApiResponse({
    status: 200,
    description: 'The employee has been successfully updated.',
    type: EmployeeResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Employee not found.' })
  @ApiBody({ type: UpdateEmployeeDto })
  async update(
    @Param('id') id: string,
    @Body() updateEmployeeDto: UpdateEmployeeDto,
    @AuthenticatedUser() currentUser: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ): Promise<EmployeeResponseDto> {
    return await this.employeesService.update(
      +id,
      updateEmployeeDto,
      currentUser.userId,
      ability,
    );
  }

  @RequirePermissions({ action: 'delete', subject: 'employees' })
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an employee by ID' })
  @ApiResponse({
    status: 204,
    description: 'The employee has been successfully deleted.',
  })
  @ApiResponse({ status: 404, description: 'Employee not found.' })
  async remove(
    @Param('id') id: string,
    @AuthenticatedUser() currentUser: AuthenticatedUserDto,
  ): Promise<void> {
    await this.employeesService.remove(+id, currentUser.userId);
  }

  @RequirePermissions({ action: 'update', subject: 'employee-hourly-rates' })
  @Post(':id/hourly-rates')
  @ApiOperation({ summary: 'Bulk upsert employee hourly rates' })
  @ApiResponse({
    status: 200,
    description: 'Hourly rates synchronized successfully.',
    type: [EmployeeHourlyRateResponseDto],
  })
  @ApiBody({ type: [UpsertEmployeeHourlyRateDto] })
  async syncHourlyRates(
    @Param('id') employeeId: string,
    @AuthenticatedUser() currentUser: AuthenticatedUserDto,
    @Body() ratesDto: UpsertEmployeeHourlyRateDto[],
  ): Promise<EmployeeHourlyRateResponseDto[]> {
    return await this.employeesService.syncHourlyRates(
      +employeeId,
      ratesDto,
      currentUser.userId,
    );
  }
}
