import { FieldValidationException } from '@common/exceptions/field-validation.exception';

/**
 * Shift time convention ("floating wall-clock").
 *
 * Shift times across StaffHub are shop-local wall-clock times (the shop runs
 * in Asia/Ho_Chi_Minh), encoded in the **UTC components** of a `Date`:
 * "08:00" is stored as `…T08:00:00.000Z`. Templates (`@db.Time`) and dated
 * instances (`MasterShift`/`SubShift` start/end) both follow it, and the
 * frontend renders them with `getUTCHours()` (`getTime()` in
 * `src/lib/utils/dateTimeHelpers.ts`).
 *
 * Every helper here reads/writes UTC components only, so the result never
 * depends on the server's process timezone (Railway runs UTC, a dev Mac runs
 * UTC+7). Never use `setHours`/`getHours` on shift times.
 */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Normalize a work date to UTC midnight of its calendar date.
 * Accepts `YYYY-MM-DD` (the frontend's `toDateOnlyString`) or a `Date` /
 * ISO string already following the floating convention.
 */
export function toWorkDate(input: string | Date): Date {
  if (typeof input === 'string') {
    const match = DATE_ONLY.exec(input);
    if (match) {
      const [, y, m, d] = match;
      return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    }
  }
  const value = new Date(input);
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

/**
 * Combine a work date with a template wall-clock time (`@db.Time`, read back
 * by Prisma as `1970-01-01THH:mm:ss.sssZ`) into a dated shift time.
 */
export function combineWorkDateAndTime(workDate: Date, time: Date): Date {
  const day = toWorkDate(workDate);
  return new Date(
    Date.UTC(
      day.getUTCFullYear(),
      day.getUTCMonth(),
      day.getUTCDate(),
      time.getUTCHours(),
      time.getUTCMinutes(),
      time.getUTCSeconds(),
      time.getUTCMilliseconds(),
    ),
  );
}

/**
 * Validate and normalize an employee termination date (first day not worked).
 * `undefined` = not provided, `null` = cleared. Throws a field error when it
 * falls before the probation or official start date (calendar-day compare).
 */
export function resolveTerminationDate(
  terminationDate: string | null | undefined,
  probationStartDate: string | Date | null | undefined,
  officialStartDate: string | Date | null | undefined,
): Date | null | undefined {
  if (terminationDate === undefined || terminationDate === null) {
    return terminationDate;
  }
  const value = toWorkDate(terminationDate);
  for (const [field, start] of [
    ['probationStartDate', probationStartDate],
    ['officialStartDate', officialStartDate],
  ] as const) {
    if (start != null && value < toWorkDate(start)) {
      throw new FieldValidationException(
        'terminationDate',
        `terminationDate must not be earlier than ${field}`,
      );
    }
  }
  return value;
}
