import { validateWeek } from './schedule-validation';
import {
  ScheduleWarning,
  ValidationCoverage,
  ValidationDay,
  ValidationEmployee,
  ValidationKhung,
  WeekValidationInput,
} from './schedule-validation.types';

// ---------------------------------------------------------------------------
// Fixture builders. Times are floating wall-clock (UTC components).
// ---------------------------------------------------------------------------

const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00.000Z`);
const wall = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00.000Z`);
const day0 = (date: string) => new Date(`${date}T00:00:00.000Z`);

function emp(
  id: number,
  fullName: string,
  extra: Partial<ValidationEmployee> = {},
): ValidationEmployee {
  return {
    id,
    fullName,
    probationStartDate: null,
    officialStartDate: null,
    terminationDate: null,
    ...extra,
  };
}

/**
 * One assigned person. `planned` = partial window ("10-12"); `reg` =
 * registration: default registered with the planned window (or whole khung),
 * `'none'` = not registered, or an explicit registration window.
 */
interface Slot {
  e: ValidationEmployee;
  planned?: [string, string];
  reg?: 'none' | 'whole' | [string, string];
}
const s = (
  e: ValidationEmployee,
  planned?: [string, string],
  reg?: Slot['reg'],
): Slot => ({ e, planned, reg });

let nextKhungId = 1;
const khungIds = new Map<string, number>();

interface KhungSpec {
  title: string;
  start: string;
  end: string;
  required?: number | null;
  max?: number | null;
  closed?: boolean;
  slots?: Slot[];
}

function khung(date: string, spec: KhungSpec): ValidationKhung {
  const id = nextKhungId++;
  khungIds.set(`${date} ${spec.title}`, id);
  const slots = spec.slots ?? [];
  return {
    id,
    title: spec.title,
    startTime: at(date, spec.start),
    endTime: at(date, spec.end),
    isClosed: spec.closed ?? false,
    requiredHeadcount: spec.required === undefined ? null : spec.required,
    maxAssignments: spec.max ?? null,
    assignments: slots.map(({ e, planned }) => ({
      employee: e,
      plannedStartTime: planned ? at(date, planned[0]) : null,
      plannedEndTime: planned ? at(date, planned[1]) : null,
    })),
    registrations: slots
      .filter(({ reg }) => reg !== 'none')
      .map(({ e, planned, reg }) => {
        const window =
          reg === 'whole' ? undefined : Array.isArray(reg) ? reg : planned;
        return {
          employeeId: e.id,
          startTime: window ? at(date, window[0]) : null,
          endTime: window ? at(date, window[1]) : null,
        };
      }),
  };
}

function day(
  date: string,
  specs: KhungSpec[],
  isClosed = false,
): ValidationDay {
  return {
    workDate: day0(date),
    isClosed,
    khung: specs.map((spec) => khung(date, spec)),
  };
}

const coverage = (
  daysOfWeek: number[],
  start: string,
  end: string,
  minHeadcount: number,
): ValidationCoverage => ({
  daysOfWeek,
  startTime: wall(start),
  endTime: wall(end),
  minHeadcount,
});

/** Compact, readable form of a warning list. */
const lines = (warnings: ScheduleWarning[]) =>
  warnings.map((w) => `${w.code} | ${w.message}`);

// ---------------------------------------------------------------------------
// Brief acceptance — NVL Sáng 8–12, Trưa 12–16, Tối 16–21:30 configured per
// QĐ-39 (brief "Headcount rules"): định mức Sáng 1 / Trưa 2 / Tối 1;
// coverage every day 10–12 ≥ 2 and 18–21:30 ≥ 2, Sunday 08–10 ≥ 2 and
// 12–16 ≥ 3; max 2 khung/day. Week of Monday 2026-12-07.
// ---------------------------------------------------------------------------

const An = emp(1, 'An');
const Binh = emp(2, 'Bình');
const Chi = emp(3, 'Chi');
const Dung = emp(4, 'Dung', { probationStartDate: day0('2026-12-01') });
const Em = emp(5, 'Em', { terminationDate: day0('2026-12-11') });
const Giang = emp(6, 'Giang');
const Ha = emp(7, 'Hà');

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const QD39_COVERAGE = [
  coverage(ALL_DAYS, '10:00', '12:00', 2),
  coverage([0], '08:00', '10:00', 2),
  coverage([0], '12:00', '16:00', 3),
  coverage(ALL_DAYS, '18:00', '21:30', 2),
];
const S1 = { title: 'Sáng', start: '08:00', end: '12:00', required: 1 };
const T2 = { title: 'Trưa', start: '12:00', end: '16:00', required: 2 };
const O1 = { title: 'Tối', start: '16:00', end: '21:30', required: 1 };
const ten: [string, string] = ['10:00', '12:00'];
const late: [string, string] = ['18:00', '21:30'];

const qd39 = (days: ValidationDay[]): WeekValidationInput => ({
  maxKhungPerDay: 2,
  coverage: QD39_COVERAGE,
  days,
});

describe('validateWeek — brief acceptance (QĐ-39 config)', () => {
  it('Mon Sáng: An whole + Chi 10-12 → no warning', () => {
    const result = validateWeek(
      qd39([day('2026-12-07', [{ ...S1, slots: [s(An), s(Chi, ten)] }])]),
    );
    expect(result).toEqual([]);
  });

  it('Mon Sáng only An → UNDER_COVERAGE 10:00–12:00 có 1/2', () => {
    const result = validateWeek(
      qd39([day('2026-12-07', [{ ...S1, slots: [s(An)] }])]),
    );
    expect(result).toEqual([
      {
        level: 'hard',
        code: 'UNDER_COVERAGE',
        date: '2026-12-07',
        from: '2026-12-07T10:00:00.000Z',
        to: '2026-12-07T12:00:00.000Z',
        message: 'Thiếu người giờ cao điểm: T2 07/12 10:00–12:00 có 1/2',
      },
    ]);
  });

  it('Mon Trưa only Chi → UNDER_HEADCOUNT 12:00–16:00 có 1/2', () => {
    const result = validateWeek(
      qd39([day('2026-12-07', [{ ...T2, slots: [s(Chi)] }])]),
    );
    expect(result).toEqual([
      {
        level: 'hard',
        code: 'UNDER_HEADCOUNT',
        date: '2026-12-07',
        subShiftId: khungIds.get('2026-12-07 Trưa'),
        from: '2026-12-07T12:00:00.000Z',
        to: '2026-12-07T16:00:00.000Z',
        message: 'Thiếu người: Trưa T2 07/12 12:00–16:00 có 1/2',
      },
    ]);
  });

  it('Tue Tối: An whole + Giang 18-21:30 → no warning; only An → UNDER_COVERAGE 18:00–21:30 có 1/2', () => {
    expect(
      validateWeek(
        qd39([day('2026-12-08', [{ ...O1, slots: [s(An), s(Giang, late)] }])]),
      ),
    ).toEqual([]);
    expect(
      lines(
        validateWeek(qd39([day('2026-12-08', [{ ...O1, slots: [s(An)] }])])),
      ),
    ).toEqual([
      'UNDER_COVERAGE | Thiếu người giờ cao điểm: T3 08/12 18:00–21:30 có 1/2',
    ]);
  });

  it('Tue Tối: Dung (probation) whole + An 18-21:30 → PROBATION 16:00–18:00, no headcount warning', () => {
    const result = validateWeek(
      qd39([day('2026-12-08', [{ ...O1, slots: [s(Dung), s(An, late)] }])]),
    );

    expect(lines(result)).toEqual([
      'PROBATION_WITHOUT_OFFICIAL | Thử việc không có nhân viên chính thức đi kèm: Dung 16:00–18:00 T3 08/12 (quản lý đứng kèm?)',
    ]);
    expect(result[0]).toMatchObject({
      employeeId: Dung.id,
      subShiftId: khungIds.get('2026-12-08 Tối'),
      from: '2026-12-08T16:00:00.000Z',
      to: '2026-12-08T18:00:00.000Z',
    });
  });

  it('Wed: An on Sáng, Trưa and Tối → exactly one MAX_KHUNG_PER_DAY', () => {
    const result = validateWeek(
      qd39([
        day('2026-12-09', [
          { ...S1, slots: [s(An), s(Chi)] },
          { ...T2, slots: [s(An), s(Chi)] },
          { ...O1, slots: [s(An), s(Binh)] },
        ]),
      ]),
    );

    expect(result).toEqual([
      {
        level: 'hard',
        code: 'MAX_KHUNG_PER_DAY',
        date: '2026-12-09',
        employeeId: An.id,
        message: 'Quá 2 khung/ngày: An – T4 09/12 (3 khung)',
      },
    ]);
  });

  it('Thu: Bình registered 10-12, assigned whole Sáng → OUTSIDE_REGISTERED_WINDOW; planned 10-12 → none', () => {
    expect(
      lines(
        validateWeek(
          qd39([
            day('2026-12-10', [
              { ...S1, slots: [s(An), s(Binh, undefined, ten)] },
            ]),
          ]),
        ),
      ),
    ).toEqual([
      'OUTSIDE_REGISTERED_WINDOW | Ngoài giờ đăng ký: Bình – Sáng T5 10/12 (đăng ký 10:00–12:00, xếp 08:00–12:00)',
    ]);
    expect(
      validateWeek(
        qd39([day('2026-12-10', [{ ...S1, slots: [s(An), s(Binh, ten)] }])]),
      ),
    ).toEqual([]);
  });

  it('Fri: Em assigned without registration on their termination date → NOT_REGISTERED + TERMINATED', () => {
    const result = validateWeek(
      qd39([
        day('2026-12-11', [
          { ...S1, slots: [s(An), s(Chi), s(Em, undefined, 'none')] },
        ]),
      ]),
    );

    expect(lines(result)).toEqual([
      'NOT_REGISTERED | Chưa đăng ký: Em – Sáng T6 11/12',
      'TERMINATED | Đã nghỉ việc: Em – Sáng T6 11/12 (nghỉ từ 11/12)',
    ]);
    expect(result.map((w) => w.employeeId)).toEqual([Em.id, Em.id]);
  });

  it('Fri: the day before termination is fine', () => {
    const result = validateWeek(
      qd39([day('2026-12-10', [{ ...S1, slots: [s(An), s(Em)] }])]),
    );
    // Em still counts on 10/12: An + Em cover 10–12.
    expect(result).toEqual([]);
  });

  const sunday = (trua: Slot[]) =>
    day('2026-12-13', [
      { ...S1, slots: [s(An), s(Chi)] },
      { ...T2, slots: trua },
      { ...O1, slots: [s(Binh), s(Giang, late)] },
    ]);

  it('Sun: Sáng An + Chi, Trưa An + Chi + Hà, Tối Bình + Giang 18-21:30 → no warning (3rd person on 10–12 only a preference)', () => {
    expect(validateWeek(qd39([sunday([s(An), s(Chi), s(Ha)])]))).toEqual([]);
  });

  it('Sun: without Hà → UNDER_COVERAGE 12:00–16:00 có 2/3', () => {
    expect(lines(validateWeek(qd39([sunday([s(An), s(Chi)])])))).toEqual([
      'UNDER_COVERAGE | Thiếu người giờ cao điểm: CN 13/12 12:00–16:00 có 2/3',
    ]);
  });

  it('Sun Sáng only An → UNDER_COVERAGE 08:00–10:00 and 10:00–12:00 có 1/2', () => {
    expect(
      lines(
        validateWeek(qd39([day('2026-12-13', [{ ...S1, slots: [s(An)] }])])),
      ),
    ).toEqual([
      'UNDER_COVERAGE | Thiếu người giờ cao điểm: CN 13/12 08:00–10:00 có 1/2',
      'UNDER_COVERAGE | Thiếu người giờ cao điểm: CN 13/12 10:00–12:00 có 1/2',
    ]);
  });

  it('Thu Tối closed (Nghỉ) and Sat closed (Đóng cửa) → no warnings for them', () => {
    const result = validateWeek(
      qd39([
        day('2026-12-10', [
          { ...S1, slots: [s(An), s(Chi)] },
          { ...T2, slots: [s(An), s(Chi)] },
          { ...O1, closed: true },
        ]),
        day('2026-12-12', [S1, T2, O1], true),
      ]),
    );
    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Generic config used by the rule-detail tests below: định mức 2–2–2,
// Sunday 10–16 ≥ 3, max 2 khung/day.
// ---------------------------------------------------------------------------

const SANG = { title: 'Sáng', start: '08:00', end: '12:00', required: 2 };
const TRUA = { title: 'Trưa', start: '12:00', end: '16:00', required: 2 };
const TOI = { title: 'Tối', start: '16:00', end: '21:30', required: 2 };

const nvlBrief = (days: ValidationDay[]): WeekValidationInput => ({
  maxKhungPerDay: 2,
  coverage: [coverage([0], '10:00', '16:00', 3)],
  days,
});

// ---------------------------------------------------------------------------
// Rule details beyond the brief bullets.
// ---------------------------------------------------------------------------

describe('validateWeek — rule details', () => {
  it('OVER_CAPACITY when a khung has more assignments than maxAssignments', () => {
    const result = validateWeek(
      nvlBrief([
        day('2026-12-07', [
          { ...SANG, max: 2, slots: [s(An), s(Binh), s(Chi)] },
        ]),
      ]),
    );
    expect(lines(result)).toEqual([
      'OVER_CAPACITY | Quá số người tối đa: Sáng T2 07/12 có 3/2',
    ]);
  });

  it('no requiredHeadcount → no headcount check; no maxKhungPerDay → no limit', () => {
    const result = validateWeek({
      maxKhungPerDay: null,
      coverage: [],
      days: [
        day('2026-12-07', [
          { ...SANG, required: null, slots: [s(An)] },
          { ...TRUA, required: null, slots: [s(An)] },
          { ...TOI, required: null, slots: [s(An)] },
        ]),
      ],
    });
    expect(result).toEqual([]);
  });

  it('a probation employee with no official colleague the whole day gets one warning per gap', () => {
    const result = validateWeek(
      nvlBrief([
        day('2026-12-07', [
          {
            ...SANG,
            required: null,
            slots: [s(Dung), s(An, ['10:00', '11:00'])],
          },
        ]),
      ]),
    );
    expect(lines(result)).toEqual([
      'PROBATION_WITHOUT_OFFICIAL | Thử việc không có nhân viên chính thức đi kèm: Dung 08:00–10:00 T2 07/12 (quản lý đứng kèm?)',
      'PROBATION_WITHOUT_OFFICIAL | Thử việc không có nhân viên chính thức đi kèm: Dung 11:00–12:00 T2 07/12 (quản lý đứng kèm?)',
    ]);
  });

  it('a terminated or another probation colleague does not count as nhân viên chính thức', () => {
    const otherProbation = emp(6, 'Gia', {
      probationStartDate: day0('2026-12-01'),
      officialStartDate: day0('2027-01-01'),
    });
    const result = validateWeek(
      nvlBrief([
        day('2026-12-11', [
          {
            ...SANG,
            required: null,
            slots: [s(Dung), s(otherProbation), s(Em)],
          },
        ]),
      ]),
    );
    expect(
      result.filter((w) => w.code === 'PROBATION_WITHOUT_OFFICIAL'),
    ).toHaveLength(2);
  });

  it('official from officialStartDate on; probation not yet started counts as official', () => {
    const becameOfficial = emp(7, 'Hà', {
      probationStartDate: day0('2026-11-01'),
      officialStartDate: day0('2026-12-07'),
    });
    const startsLater = emp(8, 'Khánh', {
      probationStartDate: day0('2026-12-20'),
    });
    const result = validateWeek(
      nvlBrief([
        day('2026-12-07', [
          { ...SANG, slots: [s(becameOfficial), s(startsLater)] },
        ]),
      ]),
    );
    expect(result).toEqual([]);
  });

  it('someone past their last day does not count towards headcount or coverage', () => {
    const result = validateWeek(
      nvlBrief([day('2026-12-11', [{ ...SANG, slots: [s(An), s(Em)] }])]),
    );
    expect(lines(result)).toEqual([
      'TERMINATED | Đã nghỉ việc: Em – Sáng T6 11/12 (nghỉ từ 11/12)',
      'UNDER_HEADCOUNT | Thiếu người: Sáng T6 11/12 08:00–12:00 có 1/2',
    ]);
  });

  it('a person in two overlapping khung is counted once branch-wide', () => {
    const result = validateWeek({
      maxKhungPerDay: null,
      coverage: [coverage([1], '10:00', '12:00', 2)],
      days: [
        day('2026-12-07', [
          { title: 'Sáng', start: '08:00', end: '12:00', slots: [s(An)] },
          { title: 'Giữa', start: '10:00', end: '15:00', slots: [s(An)] },
        ]),
      ],
    });
    expect(lines(result)).toEqual([
      'UNDER_COVERAGE | Thiếu người giờ cao điểm: T2 07/12 10:00–12:00 có 1/2',
    ]);
  });

  it('a nhân viên chính thức in another khung accompanies a probation employee', () => {
    const result = validateWeek({
      maxKhungPerDay: null,
      coverage: [],
      days: [
        day('2026-12-07', [
          { title: 'Sáng', start: '08:00', end: '12:00', slots: [s(Dung)] },
          { title: 'Giữa', start: '08:00', end: '15:00', slots: [s(An)] },
        ]),
      ],
    });
    expect(result).toEqual([]);
  });

  it('coverage ignores minutes outside open khung (closed khung, after hours)', () => {
    const result = validateWeek({
      maxKhungPerDay: null,
      coverage: [coverage([1], '10:00', '23:00', 2)],
      days: [
        day('2026-12-07', [
          { ...SANG, required: null, slots: [s(An), s(Chi)] },
          { ...TOI, required: null, closed: true },
        ]),
      ],
    });
    expect(lines(result)).toEqual([]);
  });

  it('coverage only on its weekdays', () => {
    const result = validateWeek(
      nvlBrief([day('2026-12-12', [{ ...SANG, slots: [s(An), s(Chi)] }])]),
    );
    expect(result).toEqual([]);
  });

  it('sorts by date, then time, then code, then employee', () => {
    const result = validateWeek(
      nvlBrief([
        day('2026-12-08', [
          { ...TOI, slots: [s(An)] },
          {
            ...SANG,
            slots: [s(Em, undefined, 'none'), s(Binh, undefined, 'none')],
          },
        ]),
        day('2026-12-07', [{ ...TRUA, slots: [s(Chi)] }]),
      ]),
    );
    expect(
      result.map((w) => `${w.date} ${w.code} ${w.employeeId ?? ''}`),
    ).toEqual([
      '2026-12-07 UNDER_HEADCOUNT ',
      '2026-12-08 NOT_REGISTERED 2',
      '2026-12-08 NOT_REGISTERED 5',
      '2026-12-08 UNDER_HEADCOUNT ',
    ]);
  });

  it('the result does not depend on the process timezone', () => {
    const input = () =>
      nvlBrief([
        day('2026-12-08', [
          { ...TOI, slots: [s(Dung), s(An, ['18:00', '21:30'])] },
        ]),
      ]);
    const original = process.env.TZ;
    try {
      process.env.TZ = 'Asia/Ho_Chi_Minh';
      const vn = validateWeek(input()).map((w) => w.message);
      process.env.TZ = 'America/Los_Angeles';
      const la = validateWeek(input()).map((w) => w.message);
      expect(la).toEqual(vn);
    } finally {
      process.env.TZ = original;
    }
  });
});

// ---------------------------------------------------------------------------
// Golden week 1 — NVL 30/11–06/12/2026 (`Lịch kế hoạch`, published), names
// replaced. Configured per QĐ-39 (`QD39_COVERAGE`, design D5).
// Registrations assumed to match the plan.
// ---------------------------------------------------------------------------

describe('validateWeek — golden week NVL 30/11–06/12/2026', () => {
  const [Hoa, Lan, Khoa, Van, Xuan, Minh, Kim] = [
    'Hoa',
    'Lan',
    'Khoa',
    'Vân',
    'Xuân',
    'Minh',
    'Kim',
  ].map((name, i) => emp(100 + i, name));

  const sang = (slots: Slot[]) => ({ ...S1, slots });
  const trua = (slots: Slot[]) => ({ ...T2, slots });
  const toi = (slots: Slot[]) => ({ ...O1, slots });

  const input: WeekValidationInput = {
    maxKhungPerDay: 2,
    coverage: QD39_COVERAGE,
    days: [
      day('2026-11-30', [
        sang([s(Hoa)]),
        trua([s(Hoa)]),
        toi([s(Khoa), s(Van, late)]),
      ]),
      day('2026-12-01', [
        sang([s(Hoa), s(Lan, ten)]),
        trua([s(Hoa), s(Lan)]),
        toi([s(Khoa), s(Xuan, late)]),
      ]),
      day('2026-12-02', [
        sang([s(Hoa), s(Lan, ten)]),
        trua([s(Hoa), s(Lan)]),
        toi([s(Van), s(Xuan, late)]),
      ]),
      day('2026-12-03', [
        sang([s(Hoa), s(Minh, ten)]),
        trua([s(Hoa), s(Minh)]),
        toi([s(Van), s(Khoa, late)]),
      ]),
      day('2026-12-04', [
        sang([s(Hoa), s(Lan, ten)]),
        trua([s(Hoa), s(Lan)]),
        toi([s(Xuan), s(Khoa, late)]),
      ]),
      day('2026-12-05', [
        sang([s(Minh, ['09:00', '12:00']), s(Kim, ['09:00', '12:00'])]),
        trua([s(Minh), s(Kim)]),
        toi([s(Xuan), s(Van, late)]),
      ]),
      day('2026-12-06', [
        sang([s(Minh), s(Kim)]),
        trua([s(Minh), s(Kim), s(Lan)]),
        toi([]),
      ]),
    ],
  };

  it('reports exactly the gaps the manager accepted', () => {
    expect(lines(validateWeek(input))).toEqual([
      // Sheet: "Sáng thiếu 1. Trưa thiếu 1." — same two gaps.
      'UNDER_COVERAGE | Thiếu người giờ cao điểm: T2 30/11 10:00–12:00 có 1/2',
      'UNDER_HEADCOUNT | Thiếu người: Trưa T2 30/11 12:00–16:00 có 1/2',
      // Not in the sheet (it counted 2 people): both came at 9h, so nobody
      // opens the shop 08:00–09:00.
      'UNDER_HEADCOUNT | Thiếu người: Sáng T7 05/12 08:00–09:00 có 0/1',
      // CN 10–12 with 2 people: the 3rd person from 10h is only a preference
      // (QĐ-39), not checked.
      // Sheet: "Tối thiếu 2." — khung minimum and the 18h coverage.
      'UNDER_HEADCOUNT | Thiếu người: Tối CN 06/12 16:00–21:30 có 0/1',
      'UNDER_COVERAGE | Thiếu người giờ cao điểm: CN 06/12 18:00–21:30 có 0/2',
    ]);
  });
});

// ---------------------------------------------------------------------------
// Golden week 2 — Tân Tạo 17/11–23/11/2026 (`Lịch kế hoạch`, published),
// names replaced. 4 overlapping khung, TT-01/TT-04: T2–T6 Sáng 8–13 (1),
// Giữa 10–15 (1), Chiều 12–17 (1), Tối 16–21 (2); T7 Chiều 2 người, no Tối;
// CN Sáng 8–13 (1), Giữa 9–15 (2), no Chiều, Tối 15–21 (2). Max 2 khung/day
// (TT-07). Bích is in probation 17/11–27/11 (official from 28/11).
// Entries outside their khung (not representable since P2b) are clipped to
// the khung and marked "clipped".
// ---------------------------------------------------------------------------

describe('validateWeek — golden week Tân Tạo 17/11–23/11/2026', () => {
  const [Long, Trang, Hai, Vu, Quang, Quynh] = [
    'Long',
    'Trang',
    'Hải',
    'Vũ',
    'Quang',
    'Quỳnh',
  ].map((name, i) => emp(200 + i, name));
  const Bich = emp(210, 'Bích', {
    probationStartDate: day0('2026-11-17'),
    officialStartDate: day0('2026-11-28'),
  });

  const sang = (slots: Slot[]) => ({
    title: 'Sáng',
    start: '08:00',
    end: '13:00',
    required: 1,
    slots,
  });
  const giua = (slots: Slot[], start = '10:00', required = 1) => ({
    title: 'Giữa',
    start,
    end: '15:00',
    required,
    slots,
  });
  const chieu = (slots: Slot[], required = 1) => ({
    title: 'Chiều',
    start: '12:00',
    end: '17:00',
    required,
    slots,
  });
  const toi = (slots: Slot[], start = '16:00') => ({
    title: 'Tối',
    start,
    end: '21:00',
    required: 2,
    slots,
  });

  const input: WeekValidationInput = {
    maxKhungPerDay: 2,
    coverage: [],
    days: [
      // T3: Sáng Bích | Giữa Bích, Quang 9-15 (clipped 10-15) | Chiều Long 11-16 (clipped 12-16) | Tối Vũ, Trang 17-21
      day('2026-11-17', [
        sang([s(Bich)]),
        giua([s(Bich), s(Quang)]),
        chieu([s(Long, ['12:00', '16:00'])]),
        toi([s(Vu), s(Trang, ['17:00', '21:00'])]),
      ]),
      // T4: Sáng Long 8-12 | Giữa Trang, Bích | Chiều Hải | Tối Vũ, Quang 17-21
      day('2026-11-18', [
        sang([s(Long, ['08:00', '12:00'])]),
        giua([s(Trang), s(Bich)]),
        chieu([s(Hai)]),
        toi([s(Vu), s(Quang, ['17:00', '21:00'])]),
      ]),
      // T5: Sáng Trang 8-12, Bích 8-12 | Giữa Hải 11-16, Vũ 11-16 (clipped 11-15) | Chiều – | Tối Quỳnh, Quang
      day('2026-11-19', [
        sang([s(Trang, ['08:00', '12:00']), s(Bich, ['08:00', '12:00'])]),
        giua([s(Hai, ['11:00', '15:00']), s(Vu, ['11:00', '15:00'])]),
        chieu([]),
        toi([s(Quynh), s(Quang)]),
      ]),
      // T6: Sáng Trang | Giữa Trang, Bích | Chiều Quang 11-16 (clipped 12-16) | Tối Quỳnh, Hải
      day('2026-11-20', [
        sang([s(Trang)]),
        giua([s(Trang), s(Bich)]),
        chieu([s(Quang, ['12:00', '16:00'])]),
        toi([s(Quynh), s(Hai)]),
      ]),
      // T7: Sáng Long | Giữa Hải | Chiều Quỳnh, Bích (2 người) | no Tối
      day('2026-11-21', [
        sang([s(Long)]),
        giua([s(Hai)]),
        chieu([s(Quynh), s(Bich)], 2),
      ]),
      // CN: Sáng Quỳnh 8-12 | Giữa (9–15, 2) Trang, Quang 11-16 (clipped 11-15) | Tối (15–21) Hải 16-21, Bích 16-21
      day('2026-11-22', [
        sang([s(Quynh, ['08:00', '12:00'])]),
        giua([s(Trang), s(Quang, ['11:00', '15:00'])], '09:00', 2),
        toi([s(Hai, ['16:00', '21:00']), s(Bich, ['16:00', '21:00'])], '15:00'),
      ]),
      // T2: Sáng Long 8-12 | Giữa Hải | Chiều Quỳnh | Tối Bích, Trang 17-21
      day('2026-11-23', [
        sang([s(Long, ['08:00', '12:00'])]),
        giua([s(Hai)]),
        chieu([s(Quynh)]),
        toi([s(Bich), s(Trang, ['17:00', '21:00'])]),
      ]),
    ],
  };

  // The sheet's "Cảnh báo" column only counted heads per khung: it had no
  // warning for this week except "Chiều thiếu 1." on T5 19/11. Every other
  // line below is a difference, explained where it is not the same pattern.
  it('reports khung gaps by the minute and the probation rule the sheet never checked', () => {
    expect(lines(validateWeek(input))).toEqual([
      // Sheet: no warning. Bích (probation) opened alone until Quang (Giữa)
      // came — 9h in reality, 10h after clipping.
      'PROBATION_WITHOUT_OFFICIAL | Thử việc không có nhân viên chính thức đi kèm: Bích 08:00–10:00 T3 17/11 (quản lý đứng kèm?)',
      // Sheet counted heads per khung; minute by minute Long left Chiều at
      // 16h and Trang came to Tối at 17h.
      'UNDER_HEADCOUNT | Thiếu người: Chiều T3 17/11 16:00–17:00 có 0/1',
      'UNDER_HEADCOUNT | Thiếu người: Tối T3 17/11 16:00–17:00 có 1/2',
      // "8-12" in Sáng 8–13 leaves 12–13 (Giữa/Chiều people were there).
      'UNDER_HEADCOUNT | Thiếu người: Sáng T4 18/11 12:00–13:00 có 0/1',
      'UNDER_HEADCOUNT | Thiếu người: Tối T4 18/11 16:00–17:00 có 1/2',
      'UNDER_HEADCOUNT | Thiếu người: Sáng T5 19/11 12:00–13:00 có 0/1',
      'UNDER_HEADCOUNT | Thiếu người: Giữa T5 19/11 10:00–11:00 có 0/1',
      // Sheet: "Chiều thiếu 1." — same.
      'UNDER_HEADCOUNT | Thiếu người: Chiều T5 19/11 12:00–17:00 có 0/1',
      'UNDER_HEADCOUNT | Thiếu người: Chiều T6 20/11 16:00–17:00 có 0/1',
      'UNDER_HEADCOUNT | Thiếu người: Sáng CN 22/11 12:00–13:00 có 0/1',
      'UNDER_HEADCOUNT | Thiếu người: Giữa CN 22/11 09:00–11:00 có 1/2',
      'UNDER_HEADCOUNT | Thiếu người: Tối CN 22/11 15:00–16:00 có 0/2',
      'UNDER_HEADCOUNT | Thiếu người: Sáng T2 23/11 12:00–13:00 có 0/1',
      // T2 23/11 Tối 16–17: Bích is covered by Quỳnh (Chiều until 17h), so
      // only the khung headcount is short, no probation warning.
      'UNDER_HEADCOUNT | Thiếu người: Tối T2 23/11 16:00–17:00 có 1/2',
    ]);
  });
});
