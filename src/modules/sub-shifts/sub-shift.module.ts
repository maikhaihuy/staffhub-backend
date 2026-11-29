import { Module } from '@nestjs/common';
import { PrismaModule } from '@modules/prisma/prisma.module';
import { AuditLogsModule } from '@modules/audit-logs/audit-logs.module';
import { SubShiftsController } from './sub-shift.controller';
import { SubShiftsService } from './sub-shift.service';

@Module({
  imports: [PrismaModule, AuditLogsModule],
  controllers: [SubShiftsController],
  providers: [SubShiftsService],
  exports: [SubShiftsService],
})
export class SubShiftsModule {}
