import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CoverageRequirementsController } from './coverage-requirement.controller';
import { CoverageRequirementsService } from './coverage-requirement.service';

@Module({
  imports: [PrismaModule],
  controllers: [CoverageRequirementsController],
  providers: [CoverageRequirementsService],
  exports: [CoverageRequirementsService],
})
export class CoverageRequirementsModule {}
