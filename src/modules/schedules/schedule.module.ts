import { Module } from '@nestjs/common';
import { PrismaModule } from '@modules/prisma/prisma.module';
import { AuditLogsModule } from '@modules/audit-logs/audit-logs.module';
import { MasterShiftsModule } from '@modules/master-shifts/master-shift.module';
import { SchedulesController } from './schedule.controller';
import { SchedulesService } from './schedule.service';

@Module({
  imports: [PrismaModule, AuditLogsModule, MasterShiftsModule],
  controllers: [SchedulesController],
  providers: [SchedulesService],
})
export class SchedulesModule {}
