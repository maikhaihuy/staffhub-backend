import {
  combineWorkDateAndTime,
  toWorkDate,
} from '@common/helpers/shift-time.helper';
import {
  countSegments,
  Interval,
  intersectIntervals,
  subtractIntervals,
  unionIntervals,
} from '@common/helpers/interval.helper';
import {
  SCHEDULE_WARNING_CODES,
  ScheduleWarning,
  ScheduleWarningCode,
  ValidationAssignment,
  ValidationDay,
  ValidationEmployee,
  ValidationKhung,
  WeekValidationInput,
} from './schedule-validation.types';

/**
 * Pure week validator (schedule-rule-validation, design D1–D4).
 *
 * No Prisma, no Nest: the service loads one branch week and passes plain
 * data. Presence is an assignment's planned window, else the whole khung,
 * compared minute by minute through `interval.helper.ts`. Closed days and
 * closed khung produce no warnings and count nobody. All times are floating
 * wall-clock values: only UTC getters are used.
 */
export function validateWeek(input: WeekValidationInput): ScheduleWarning[] {
  const sortable: SortableWarning[] = [];
  for (const day of input.days) {
    if (day.isClosed) continue;
    sortable.push(...validateDay(day, input));
  }
  return sortable.sort(compareWarnings).map(withoutSortKey);
}

interface SortableWarning extends ScheduleWarning {
  sortTime: number;
}

function withoutSortKey(warning: SortableWarning): ScheduleWarning {
  const result: Partial<SortableWarning> = { ...warning };
  delete result.sortTime;
  return result as ScheduleWarning;
}

interface Present {
  khung: ValidationKhung;
  assignment: ValidationAssignment;
  interval: Interval;
}

function validateDay(
  day: ValidationDay,
  input: WeekValidationInput,
): SortableWarning[] {
  const workDate = toWorkDate(day.workDate);
  const date = workDate.toISOString().slice(0, 10);
  const label = dayLabel(workDate);
  const openKhung = day.khung.filter((k) => !k.isClosed);
  const considered = unionIntervals(openKhung.map(khungInterval));
  const out: SortableWarning[] = [];
  const warn = (
    w: Omit<SortableWarning, 'level' | 'date' | 'sortTime'>,
    sortTime: number,
  ) => out.push({ level: 'hard', date, ...w, sortTime });

  const present: Present[] = openKhung.flatMap((khung) =>
    khung.assignments.map((assignment) => ({
      khung,
      assignment,
      interval: presentInterval(khung, assignment),
    })),
  );

  // Someone past their last day is not counted as staff: the khung shows the
  // gap the manager will face once the TERMINATED assignment is removed.
  const working = present.filter(
    (p) => !isTerminated(p.assignment.employee, workDate),
  );

  // Per assignment: registration and employment.
  for (const { khung, assignment, interval } of present) {
    const { employee } = assignment;
    const where = `${employee.fullName} – ${khung.title} ${label}`;
    const base = {
      subShiftId: khung.id,
      employeeId: employee.id,
    };
    const sortTime = khung.startTime.getTime();

    const registration = khung.registrations.find(
      (r) => r.employeeId === employee.id,
    );
    if (!registration) {
      warn(
        { ...base, code: 'NOT_REGISTERED', message: `Chưa đăng ký: ${where}` },
        sortTime,
      );
    } else if (registration.startTime && registration.endTime) {
      const reg = {
        start: registration.startTime.getTime(),
        end: registration.endTime.getTime(),
      };
      if (interval.start < reg.start || interval.end > reg.end) {
        warn(
          {
            ...base,
            code: 'OUTSIDE_REGISTERED_WINDOW',
            message:
              `Ngoài giờ đăng ký: ${where} ` +
              `(đăng ký ${range(reg)}, xếp ${range(interval)})`,
          },
          sortTime,
        );
      }
    }

    if (isTerminated(employee, workDate)) {
      warn(
        {
          ...base,
          code: 'TERMINATED',
          message:
            `Đã nghỉ việc: ${where} ` +
            `(nghỉ từ ${ddmm(toWorkDate(employee.terminationDate!))})`,
        },
        sortTime,
      );
    }
  }

  // Per employee: khung per day.
  if (input.maxKhungPerDay !== null) {
    for (const [employee, rows] of byEmployee(present)) {
      if (rows.length > input.maxKhungPerDay) {
        warn(
          {
            code: 'MAX_KHUNG_PER_DAY',
            employeeId: employee.id,
            message:
              `Quá ${input.maxKhungPerDay} khung/ngày: ${employee.fullName} – ` +
              `${label} (${rows.length} khung)`,
          },
          workDate.getTime(),
        );
      }
    }
  }

  // Probation employees need a nhân viên chính thức present (Q1).
  const officialPresence = present
    .filter((p) => isOfficial(p.assignment.employee, workDate))
    .map((p) => p.interval);
  for (const [employee, rows] of byEmployee(present)) {
    if (!isProbation(employee, workDate)) continue;
    const alone = subtractIntervals(
      intersectIntervals(
        rows.map((r) => r.interval),
        considered,
      ),
      officialPresence,
    );
    for (const gap of alone) {
      const khung = rows
        .filter(
          (r) => r.interval.start <= gap.start && gap.start < r.interval.end,
        )
        .sort((a, b) => a.interval.start - b.interval.start)[0].khung;
      warn(
        {
          code: 'PROBATION_WITHOUT_OFFICIAL',
          subShiftId: khung.id,
          employeeId: employee.id,
          ...fromTo(gap),
          message:
            `Thử việc không có nhân viên chính thức đi kèm: ` +
            `${employee.fullName} ${range(gap)} ${label} (quản lý đứng kèm?)`,
        },
        khung.startTime.getTime(),
      );
    }
  }

  // Per khung: headcount and capacity.
  for (const khung of openKhung) {
    const sortTime = khung.startTime.getTime();
    const required = khung.requiredHeadcount;
    if (required !== null) {
      const members = working
        .filter((p) => p.khung === khung)
        .map((p) => [p.interval]);
      for (const seg of countSegments([khungInterval(khung)], members)) {
        if (seg.count >= required) continue;
        warn(
          {
            code: 'UNDER_HEADCOUNT',
            subShiftId: khung.id,
            ...fromTo(seg),
            message:
              `Thiếu người: ${khung.title} ${label} ${range(seg)} ` +
              `có ${seg.count}/${required}`,
          },
          sortTime,
        );
      }
    }
    const max = khung.maxAssignments;
    if (max !== null && khung.assignments.length > max) {
      warn(
        {
          code: 'OVER_CAPACITY',
          subShiftId: khung.id,
          message:
            `Quá số người tối đa: ${khung.title} ${label} ` +
            `có ${khung.assignments.length}/${max}`,
        },
        sortTime,
      );
    }
  }

  // Branch-wide coverage windows (0 = Sunday).
  const people = [...byEmployee(working).values()].map((rows) =>
    rows.map((r) => r.interval),
  );
  for (const row of input.coverage) {
    if (!row.daysOfWeek.includes(workDate.getUTCDay())) continue;
    const window = intersectIntervals(
      [
        {
          start: combineWorkDateAndTime(workDate, row.startTime).getTime(),
          end: combineWorkDateAndTime(workDate, row.endTime).getTime(),
        },
      ],
      considered,
    );
    for (const seg of countSegments(window, people)) {
      if (seg.count >= row.minHeadcount) continue;
      warn(
        {
          code: 'UNDER_COVERAGE',
          ...fromTo(seg),
          message:
            `Thiếu người giờ cao điểm: ${label} ${range(seg)} ` +
            `có ${seg.count}/${row.minHeadcount}`,
        },
        seg.start,
      );
    }
  }

  return out;
}

function khungInterval(khung: ValidationKhung): Interval {
  return { start: khung.startTime.getTime(), end: khung.endTime.getTime() };
}

function presentInterval(
  khung: ValidationKhung,
  assignment: ValidationAssignment,
): Interval {
  if (assignment.plannedStartTime && assignment.plannedEndTime) {
    return {
      start: assignment.plannedStartTime.getTime(),
      end: assignment.plannedEndTime.getTime(),
    };
  }
  return khungInterval(khung);
}

/** Present rows grouped by employee, in first-seen order. */
function byEmployee(present: Present[]): Map<ValidationEmployee, Present[]> {
  const byId = new Map<number, Present[]>();
  for (const p of present) {
    const rows = byId.get(p.assignment.employee.id) ?? [];
    rows.push(p);
    byId.set(p.assignment.employee.id, rows);
  }
  return new Map(
    [...byId.values()].map((rows) => [rows[0].assignment.employee, rows]),
  );
}

/** First day not worked has been reached. */
function isTerminated(employee: ValidationEmployee, workDate: Date): boolean {
  return (
    employee.terminationDate !== null &&
    toWorkDate(employee.terminationDate).getTime() <= workDate.getTime()
  );
}

/** `probationStartDate ≤ date < officialStartDate` (or no official date yet). */
function isProbation(employee: ValidationEmployee, workDate: Date): boolean {
  if (employee.probationStartDate === null) return false;
  const date = workDate.getTime();
  if (toWorkDate(employee.probationStartDate).getTime() > date) return false;
  return (
    employee.officialStartDate === null ||
    date < toWorkDate(employee.officialStartDate).getTime()
  );
}

/** "Nhân viên chính thức": not in probation and not terminated on that date. */
function isOfficial(employee: ValidationEmployee, workDate: Date): boolean {
  return !isProbation(employee, workDate) && !isTerminated(employee, workDate);
}

function fromTo(i: Interval): { from: string; to: string } {
  return {
    from: new Date(i.start).toISOString(),
    to: new Date(i.end).toISOString(),
  };
}

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const pad = (n: number) => String(n).padStart(2, '0');

function ddmm(date: Date): string {
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}`;
}

/** "T2 07/12", "CN 13/12". */
function dayLabel(workDate: Date): string {
  return `${WEEKDAY[workDate.getUTCDay()]} ${ddmm(workDate)}`;
}

function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** "08:00–10:00" */
function range(i: Interval): string {
  return `${hhmm(i.start)}–${hhmm(i.end)}`;
}

function compareWarnings(a: SortableWarning, b: SortableWarning): number {
  return (
    a.date.localeCompare(b.date) ||
    a.sortTime - b.sortTime ||
    codeRank(a.code) - codeRank(b.code) ||
    (a.employeeId ?? 0) - (b.employeeId ?? 0) ||
    (a.from ?? '').localeCompare(b.from ?? '')
  );
}

function codeRank(code: ScheduleWarningCode): number {
  return SCHEDULE_WARNING_CODES.indexOf(code);
}
