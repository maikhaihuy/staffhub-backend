import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { LeaveRequestsService } from './leave-requests.service';
import { CreateLeaveRequestDto } from './dto/create-leave-request.dto';
import { UpdateLeaveRequestDto } from './dto/update-leave-request.dto';
import { ApproveLeaveRequestDto } from './dto/approve-leave-request.dto';
import { LeaveRequestResponseDto } from './dto/leave-request-response.dto';
import { RequirePermissions } from '@common/decorators/permissions.decorator';
import { AuthenticatedUser } from '@modules/auth/decorators/authenticated-user.decorator';
import { AuthenticatedUserDto } from '@modules/auth/dto/authenticated-user.dto';
import { CaslAbility } from '@modules/auth/decorators/casl-ability.decorator';
import type { AppAbility } from '@modules/casl/casl-ability.factory';
import { LeaveStatus } from '@prisma/client';

@ApiTags('leave-requests')
@ApiBearerAuth()
@Controller('leave-requests')
export class LeaveRequestsController {
  constructor(private readonly leaveRequestsService: LeaveRequestsService) {}

  @RequirePermissions({ action: 'create', subject: 'leave-requests' })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new leave request' })
  @ApiResponse({
    status: 201,
    description: 'Leave request created successfully',
    type: LeaveRequestResponseDto,
  })
  @ApiBody({ type: CreateLeaveRequestDto })
  async create(
    @Body() createDto: CreateLeaveRequestDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ): Promise<LeaveRequestResponseDto> {
    return this.leaveRequestsService.create(
      createDto,
      user.userId,
      ability,
      user.employeeId,
    );
  }

  @RequirePermissions({ action: 'read', subject: 'leave-requests' })
  @Get()
  @ApiOperation({ summary: 'Get all leave requests' })
  @ApiResponse({
    status: 200,
    description: 'List of leave requests',
    type: [LeaveRequestResponseDto],
  })
  async findAll(
    @CaslAbility() ability: AppAbility,
  ): Promise<LeaveRequestResponseDto[]> {
    return this.leaveRequestsService.findAll(ability);
  }

  @RequirePermissions({ action: 'read', subject: 'leave-requests' })
  @Get(':id')
  @ApiOperation({ summary: 'Get leave request by ID' })
  @ApiResponse({
    status: 200,
    description: 'Leave request found',
    type: LeaveRequestResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Leave request not found' })
  async findOne(
    @Param('id') id: string,
    @CaslAbility() ability: AppAbility,
  ): Promise<LeaveRequestResponseDto> {
    return this.leaveRequestsService.findOne(+id, ability);
  }

  @RequirePermissions({ action: 'read', subject: 'leave-requests' })
  @Get('status/:status')
  @ApiOperation({ summary: 'Get leave requests by status' })
  @ApiResponse({
    status: 200,
    description: 'List of leave requests with specified status',
    type: [LeaveRequestResponseDto],
  })
  async findByStatus(
    @Param('status') status: LeaveStatus,
    @CaslAbility() ability: AppAbility,
  ): Promise<LeaveRequestResponseDto[]> {
    return this.leaveRequestsService.findByStatus(status, ability);
  }

  @RequirePermissions({ action: 'read', subject: 'leave-requests' })
  @Get('employee/:employeeId')
  @ApiOperation({ summary: 'Get leave requests for an employee' })
  @ApiResponse({
    status: 200,
    description: 'List of leave requests for the employee',
    type: [LeaveRequestResponseDto],
  })
  async findByEmployee(
    @Param('employeeId') employeeId: string,
    @CaslAbility() ability: AppAbility,
  ): Promise<LeaveRequestResponseDto[]> {
    return this.leaveRequestsService.findByEmployee(+employeeId, ability);
  }

  @RequirePermissions({ action: 'update', subject: 'leave-requests' })
  @Put(':id')
  @ApiOperation({ summary: 'Update a leave request' })
  @ApiResponse({
    status: 200,
    description: 'Leave request updated successfully',
    type: LeaveRequestResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Leave request not found' })
  @ApiBody({ type: UpdateLeaveRequestDto })
  async update(
    @Param('id') id: string,
    @Body() updateDto: UpdateLeaveRequestDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ): Promise<LeaveRequestResponseDto> {
    return this.leaveRequestsService.update(
      +id,
      updateDto,
      user.userId,
      ability,
    );
  }

  @RequirePermissions({ action: 'approve', subject: 'leave-requests' })
  @Put(':id/approve')
  @ApiOperation({ summary: 'Approve or reject a leave request' })
  @ApiResponse({
    status: 200,
    description: 'Leave request approved/rejected successfully',
    type: LeaveRequestResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Leave request not found' })
  @ApiBody({ type: ApproveLeaveRequestDto })
  async approve(
    @Param('id') id: string,
    @Body() approveDto: ApproveLeaveRequestDto,
    @AuthenticatedUser() user: AuthenticatedUserDto,
  ): Promise<LeaveRequestResponseDto> {
    return this.leaveRequestsService.approve(+id, approveDto, user.userId);
  }

  @RequirePermissions({ action: 'cancel', subject: 'leave-requests' })
  @Put(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel a leave request' })
  @ApiResponse({
    status: 200,
    description: 'Leave request cancelled successfully',
    type: LeaveRequestResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Leave request not found' })
  async cancel(
    @Param('id') id: string,
    @AuthenticatedUser() user: AuthenticatedUserDto,
    @CaslAbility() ability: AppAbility,
  ): Promise<LeaveRequestResponseDto> {
    return this.leaveRequestsService.cancel(+id, user.userId, ability);
  }

  @RequirePermissions({ action: 'delete', subject: 'leave-requests' })
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a leave request' })
  @ApiResponse({
    status: 204,
    description: 'Leave request deleted successfully',
  })
  @ApiResponse({ status: 404, description: 'Leave request not found' })
  async remove(
    @Param('id') id: string,
    @AuthenticatedUser() user: AuthenticatedUserDto,
  ): Promise<void> {
    await this.leaveRequestsService.remove(+id, user.userId);
  }
}
