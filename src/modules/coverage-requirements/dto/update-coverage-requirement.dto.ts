import { PartialType } from '@nestjs/swagger';
import { CreateCoverageRequirementDto } from './create-coverage-requirement.dto';

export class UpdateCoverageRequirementDto extends PartialType(
  CreateCoverageRequirementDto,
) {}
