import { Module } from '@nestjs/common';
import { PrismaModule } from '@modules/prisma/prisma.module';
import { AuditLogsModule } from '@modules/audit-logs/audit-logs.module';
import { MasterShiftsController } from './master-shift.controller';
import { MasterShiftsService } from './master-shift.service';

@Module({
  imports: [PrismaModule, AuditLogsModule],
  controllers: [MasterShiftsController],
  providers: [MasterShiftsService],
  exports: [MasterShiftsService],
})
export class MasterShiftsModule {}
