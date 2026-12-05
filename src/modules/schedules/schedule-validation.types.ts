/**
 * Input and output of the pure week validator (schedule-rule-validation).
 *
 * Every time is a floating wall-clock `Date` (shop-local time in the UTC
 * components, see `shift-time.helper.ts`). Khung, planned and registration
 * times are dated; coverage times are `@db.Time` values (`1970-01-01THH:mm`).
 */

/** Rule codes, in the order warnings of the same time are sorted. */
export const SCHEDULE_WARNING_CODES = [
  'NOT_REGISTERED',
  'OUTSIDE_REGISTERED_WINDOW',
  'TERMINATED',
  'MAX_KHUNG_PER_DAY',
  'PROBATION_WITHOUT_OFFICIAL',
  'UNDER_HEADCOUNT',
  'UNDER_COVERAGE',
  'OVER_CAPACITY',
] as const;

export type ScheduleWarningCode = (typeof SCHEDULE_WARNING_CODES)[number];

/** Only hard rules exist for now (P3 Q5); the field leaves room for soft ones. */
export type ScheduleWarningLevel = 'hard';

export interface ScheduleWarning {
  level: ScheduleWarningLevel;
  code: ScheduleWarningCode;
  /** Work date `YYYY-MM-DD`. */
  date: string;
  subShiftId?: number;
  employeeId?: number;
  /** Floating wall-clock ISO timestamp; `to` is exclusive. */
  from?: string;
  to?: string;
  /** Vietnamese, for the manager. */
  message: string;
}

export interface ValidationEmployee {
  id: number;
  fullName: string;
  probationStartDate: Date | null;
  officialStartDate: Date | null;
  terminationDate: Date | null;
}

export interface ValidationAssignment {
  employee: ValidationEmployee;
  /** Both null = whole khung. */
  plannedStartTime: Date | null;
  plannedEndTime: Date | null;
}

export interface ValidationRegistration {
  employeeId: number;
  /** Both null = whole khung. */
  startTime: Date | null;
  endTime: Date | null;
}

export interface ValidationKhung {
  id: number;
  title: string;
  startTime: Date;
  endTime: Date;
  isClosed: boolean;
  requiredHeadcount: number | null;
  maxAssignments: number | null;
  assignments: ValidationAssignment[];
  registrations: ValidationRegistration[];
}

export interface ValidationDay {
  workDate: Date;
  isClosed: boolean;
  khung: ValidationKhung[];
}

export interface ValidationCoverage {
  /** 0 = Sunday … 6 = Saturday. */
  daysOfWeek: number[];
  startTime: Date;
  endTime: Date;
  minHeadcount: number;
}

export interface WeekValidationInput {
  maxKhungPerDay: number | null;
  coverage: ValidationCoverage[];
  days: ValidationDay[];
}
