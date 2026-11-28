import { CoverageRequirementResponseDto } from './dto/coverage-requirement-response.dto';
import { CoverageRequirementWithRelations } from './coverage-requirement.types';

export class CoverageRequirementMapper {
  static toDto(
    this: void,
    row: CoverageRequirementWithRelations,
  ): CoverageRequirementResponseDto {
    return {
      id: row.id,
      branchId: row.branchId,
      daysOfWeek: [...row.daysOfWeek].sort((a, b) => a - b),
      startTime: row.startTime,
      endTime: row.endTime,
      minHeadcount: row.minHeadcount,
      note: row.note,
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      updatedAt: row.updatedAt,
      updatedBy: row.updatedBy,
    };
  }

  static toDtos(
    this: void,
    rows: CoverageRequirementWithRelations[],
  ): CoverageRequirementResponseDto[] {
    return rows.map(CoverageRequirementMapper.toDto);
  }
}
