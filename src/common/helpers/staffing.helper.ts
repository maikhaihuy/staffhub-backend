import { FieldValidationException } from '@common/exceptions/field-validation.exception';

/**
 * `requiredHeadcount` is the minimum people a khung needs (định mức);
 * `maxAssignments` is the optional ceiling. When both are set the minimum
 * may not exceed the ceiling. Pass the values after merging the request with
 * what is already stored, so partial updates are checked too.
 */
export function assertHeadcountWithinCeiling(
  requiredHeadcount: number | null | undefined,
  maxAssignments: number | null | undefined,
): void {
  if (
    requiredHeadcount != null &&
    maxAssignments != null &&
    requiredHeadcount > maxAssignments
  ) {
    throw new FieldValidationException(
      'requiredHeadcount',
      `requiredHeadcount (${requiredHeadcount}) must not exceed maxAssignments (${maxAssignments})`,
    );
  }
}

/** Merge an optional update value with the stored one (`undefined` = keep, `null` = clear). */
export function mergeNullable<T>(
  incoming: T | null | undefined,
  stored: T | null | undefined,
): T | null {
  return incoming === undefined ? (stored ?? null) : incoming;
}
