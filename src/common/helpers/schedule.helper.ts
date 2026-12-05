import { BadRequestException } from '@nestjs/common';
import { toWorkDate } from './shift-time.helper';

/**
 * Weekly schedule helpers (weekly-schedule-lifecycle).
 *
 * All values follow the floating wall-clock convention of
 * `shift-time.helper.ts`: shop-local time lives in the UTC components of a
 * `Date`. "Now" in shop time is therefore the real instant shifted by the
 * shop's UTC offset, so it can be compared directly with floating shift
 * times and work dates.
 */

/** Asia/Ho_Chi_Minh is UTC+07:00 all year (no DST). */
export const SHOP_UTC_OFFSET_MINUTES = 7 * 60;

/** Default hours before `weekStart` 00:00 at which staff registration closes. */
export const DEFAULT_REGISTRATION_CLOSE_HOURS = 24;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_START = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Current shop-local wall-clock time, in the floating convention. */
export function shopNow(now: Date = new Date()): Date {
  return new Date(now.getTime() + SHOP_UTC_OFFSET_MINUTES * 60 * 1000);
}

/**
 * Parse a `YYYY-MM-DD` week start that must be a real date falling on a
 * Monday. Returns the work date at UTC midnight.
 */
export function parseWeekStart(input: unknown): Date {
  const match = typeof input === 'string' ? WEEK_START.exec(input) : null;
  if (match) {
    const [, y, m, d] = match.map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    const isRealDate =
      date.getUTCFullYear() === y &&
      date.getUTCMonth() === m - 1 &&
      date.getUTCDate() === d;
    if (isRealDate && date.getUTCDay() === 1) return date;
  }
  throw new BadRequestException('weekStart phải là thứ Hai (YYYY-MM-DD)');
}

/** The 7 work dates Monday..Sunday starting at `weekStart`. */
export function weekDates(weekStart: Date): Date[] {
  const start = toWorkDate(weekStart);
  return Array.from(
    { length: 7 },
    (_, i) => new Date(start.getTime() + i * DAY_MS),
  );
}

/** Monday (work date) of the week containing `workDate`. */
export function weekStartOf(workDate: Date): Date {
  const date = toWorkDate(workDate);
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - daysSinceMonday * DAY_MS);
}

/** Sunday of the week starting at `weekStart`. */
export function weekEnd(weekStart: Date): Date {
  return weekDates(weekStart)[6];
}

/**
 * Registration deadline: `weekStart` 00:00 shop time minus the branch's
 * `availabilityCloseHoursBefore` (default 24 h, i.e. end of Saturday).
 */
export function registrationDeadline(
  weekStart: Date,
  closeHoursBefore?: number | null,
): Date {
  const hours = closeHoursBefore ?? DEFAULT_REGISTRATION_CLOSE_HOURS;
  return new Date(toWorkDate(weekStart).getTime() - hours * HOUR_MS);
}

export function isRegistrationClosed(
  weekStart: Date,
  closeHoursBefore?: number | null,
  now: Date = new Date(),
): boolean {
  return (
    shopNow(now).getTime() >=
    registrationDeadline(weekStart, closeHoursBefore).getTime()
  );
}

/** A khung is effectively closed when it or its day is closed. */
export function isEffectivelyClosed(subShift: {
  isClosed: boolean;
  masterShift: { isClosed: boolean };
}): boolean {
  return subShift.isClosed || subShift.masterShift.isClosed;
}

/** 409 when closing a day/khung that still has assignments (Q5). */
export const CLOSE_STAFFED_MESSAGE =
  'Khung đã có người, gỡ phân ca trước khi đóng';

/** 409 when assigning into a closed khung or a closed day. */
export const ASSIGN_CLOSED_MESSAGE =
  'Khung đã nghỉ hoặc ngày đóng cửa, không thể phân ca';

/**
 * Staff registration errors (availability-deadline-and-planned-window).
 * `details.code` is what `GlobalExceptionFilter` forwards, so the UI can
 * branch on it instead of parsing the Vietnamese message.
 */
export const REGISTRATION_CLOSED = {
  message: 'Đã hết hạn đăng ký ca của tuần này',
  details: { code: 'REGISTRATION_CLOSED' },
} as const;

export const ALREADY_ASSIGNED = {
  message: 'Bạn đã được xếp ca này, liên hệ quản lý để đổi',
  details: { code: 'ALREADY_ASSIGNED' },
} as const;

export const SHIFT_CLOSED = {
  message: 'Khung đã nghỉ hoặc ngày đóng cửa, không thể đăng ký',
  details: { code: 'SHIFT_CLOSED' },
} as const;

export const BRANCH_NOT_MEMBER = {
  message: 'Bạn chỉ có thể đăng ký ca ở chi nhánh mình làm việc',
  details: { code: 'BRANCH_NOT_MEMBER' },
} as const;
